# Changelog

What changed in each Sova release, newest first: the highlights, written by hand, not a commit
list. The install command installs the newest release (the `stable` tag); `SOVA_REF=vX.Y.Z` installs
or keeps one release. How a release is cut: [CONTRIBUTING.md](CONTRIBUTING.md#releases).

## v0.25.0 — 2026-12-24

Extensions reach into the chat itself (a tab beside it, + menu rows, cards that wait on you, modes,
a say before an agent's edit) and get a development mode; the Lookbook's chats get a real composer
and a Gallery that follows a run; Overseers may start any profile; GLM-5.4 joins the Z.ai models.
14 commits on the main line since v0.24.0 (7 merged branches). The highlights:

- **Extensions in the chat.** An extension can now have its own tab in the session pane, rows in
  the message box's **+** menu, cards that wait for your answer (counted in Needs you), modes with
  tools that call its program under one approval, a refusal before an agent's edit (shown in the
  chat, with **Allow Once**), quiet check chats kept out of your lists, and a word on a finished
  branch shown beside Ready to land and in Land's confirm, never holding it. Authors get the guide in
  `docs/customization.md` and `node scripts/extension-check.mjs` to check one before sharing it.
- **Development mode for extensions.** A per-extension switch in Settings → Extensions (or
  **Turn on development mode** in its review): approve once, and edits to its folder go live with no
  trip to Settings. Open pages refresh at their place on each reload, a **Development** chip shows
  it is on, and chats working on the extension get a reload tool. Anything that can write the folder
  then changes what runs as you: turn it on only for a folder you trust, and off when done.
- **Lookbook.** Its chat boxes work like the main composer: they grow as you type, send at once,
  keep a waiting list with **Remove**, and take the mic and attached images. A designer that is
  thinking counts as active, so it is no longer stopped at 10 minutes (its tile shows Thinking).
  The **Gallery** follows a run as it goes, lists pages a chat fetched, keeps one tile per picture,
  and has **Show in Chat** for designs and page assets.
- **Overseers start any profile.** The profile setting "The Overseer may start it" is gone; any
  profile asked for can be started, and a project overseer's session powers still need your turn.
  Saved values are read and ignored.
- **GLM-5.4** is in the Z.ai models, first in the Lookbook picker's Z.ai list.

**Going back to v0.24.0:** your settings, chats and logins keep their format. v0.24.0 has no
development mode (edits to an extension's folder need your approval again), refuses an extension
whose `needsContract` names the new places, and honours the old "The Overseer may start it" values again.

## v0.24.0 — 2026-12-22

Settings tidied screen by screen: one layout for every form, questions that never confirm on a stray Enter, failed panels that say so, and rows that keep their buttons beside their words on a phone.

## v0.23.1 — 2026-12-22

Opus 5.6 and Sonnet 5.6 as the current Claude models (the built-in profile and shipped playbooks move to Opus 5.6), Lookbook picks that stay on the card with effort you choose, and each Ollama Cloud model's output limit re-read at every check.

## v0.23.0 — 2026-12-21

Settings rebuilt into five groups with a search, Fireworks as a model provider, an installer that
needs no Node.js, extension labels and filters on the session list, and a shorter composer menu.
36 commits on the main line since v0.22.1 (17 merged branches). The highlights:

- **Settings, rebuilt.** The 22 screens sit in five named groups (Personal settings, Models and
  access, Agent behavior, Tools and services, Projects and sharing), every one drawn the same way.
  **Find a setting** in the dialog's head (or `/`) finds a screen, a section or a single setting by
  its name or an old one. A tab holding unsaved changes ends in a dot, a save that only partly worked
  says which part was kept, and each screen loads when you first open it. Organizations is now
  **Hand-off defaults**; its address is unchanged. Settings → Accounts keeps its place while you sign
  in, and Claude and OpenAI sign-ins follow the same steps.
- **Fireworks.** Add a Fireworks API key on its own tab in Settings → Accounts. Sova asks Fireworks
  which models that key may really use and offers only those in the model picker; Settings → Models
  shows the ones it may use, the ones it is refused, and when they were last checked. Fireworks models
  you wrote into `models.json` by hand stay as you wrote them.
- **A smaller installer.** The install command no longer needs Node.js, npm or pnpm: Sova brings its
  own Bun and pnpm. Run by hand it shows one list of what it will add and asks one question, asks
  for the administrator password at most once, and adds the system programs and helpers itself on
  Arch, Debian, Ubuntu and Fedora. Each question has a switch for unattended runs.
- **Extensions on the session list.** An extension can show labels on session rows, in a chat's
  head and on the details card, and put its own controls at the top of the session list, including a
  filter; while one is on, the list says how many sessions it leaves out. An extension's page has
  **Hide/Show Labels on Sessions**. Extension programs restart when what they were started with
  changes.
- **Composer.** The **+** button opens a short menu again, Attach images first (Ctrl/⌘+K is
  unchanged), and large pictures are made smaller on your device before they upload.
- **Profiles and modes.** With no default profile chosen, the mode menu says which modes new chats
  start in. **Update {name}** saves a chat's setup into its profile, and **Reset to Defaults** returns
  a built-in profile you changed to what Sova ships.
- **Smaller things.** Settings → Accounts lists logins moved to another Sova, with **Take Back**;
  login reservations hold up to 512 groups. The workers' timeline reports starts, finishes and idle
  time truthfully. Your own page's messages read You, not From another computer. Align's
  recommendation is always one of its question's options. The model list no longer shows the old
  list for a moment after Sign In or Sign Out.

**Going back to v0.22.1:** your settings, chats and logins keep their format. v0.22.1 has no
Fireworks tab or Fireworks models (your key stays stored, unused), ignores extensions' labels and
list controls, and shows Settings in its old layout. Going back runs v0.22.1's own install script,
which needs Node.js 22.19 or newer: Go Back in Settings → Updates does that by itself; from a
terminal, fetch `scripts/install.sh` from the `v0.22.1` tag instead of `stable`, since this
release's script refuses a release that old.

## v0.22.1 — 2026-12-16

Keyboard shortcuts you can set and a command palette, search in archived chats, a project Spec tab,
Lookbook material, logins reserved for groups of computers, and fixes for live chats wrongly called
dead (#38) and session-list slowdowns (#39).

## v0.22.0 — 2026-12-14

Scratch sessions, extension tabs in the New Session dialog, landing several branches in a set order,
compressed chats you can read again, and two Experimental switches for teams and workers. 22 commits
on the main line since v0.21.0 (11 merged branches). The highlights:

- **Scratch sessions.** **Create Scratch Session** in the New Session dialog starts a chat in an
  empty folder of its own. Scratch sessions sit in their own Scratch region under Folders and are
  never archived: **Delete** removes one with its folder, its helpers and their Claude Code copies,
  and **Delete All** clears the region. A chat started from a scratch session (Run Again, a playbook
  in a new chat) is a scratch session too. They start in the normal mode with align and spec off.
- **Extension tabs in New Session.** An extension can add its own tab to the New Session dialog
  and start a session from it. One session starts at a time across the whole page, each tab shows
  its own errors, and Esc closes the dialog from inside a tab. **Hide in New Session** on the
  extension's page takes its tab away, and Sova mutes a tab after 3 bad answers.
- **Merge queue: land in order.** **Land in Strict Order** holds each branch until the one before it
  lands; the queue shows Holding and each row says where it lands ("Lands 2nd · after feat/a").
  **Land All** under a chat's worktrees lands every ready branch at once, in order or not, and
  typing "land it" for several branches records them as one set in the order the chat chose.
- **Compressed chats read again.** An archived chat that Sova compressed opens read-only, as any
  archived chat does, without unpacking it; anything that would change it is refused until you
  unarchive it, and a share of it keeps working. A compressed chat can't be transported.
- **Experimental: Team briefing and plan hand-off.** Settings → Experimental gains **Team briefing**:
  a team member starts with its role alone and waits, running nothing, until the coordinator sends
  its brief; a team keeps the mode it was created with. **Hand a chat's plan to its workers** passes
  the chat's plan to the workers it starts, shown as a plan chip on their rows. Both are off by
  default; off, teams and workers work as before.
- **Smaller things.** A chat's head has a project button (a compass) that opens its project's page,
  and the details panel links a chat in a worktree to its project. The update dot also marks
  Settings' General tab and its Updates heading. Spec: each promise is dated by when its words and
  its code last changed, a landing keeps the check it ran, and every Land confirm says what the
  branch's spec files carry. GPT-6.3 Astra joins the ChatGPT sign-in, and GPT-6.2 Astra's context
  reads 1.05M.

**Going back to v0.21.0:** your settings and ordinary chats keep their format. v0.21.0 doesn't know
scratch sessions: they show as ordinary chats in their own folders, to archive or keep by hand. It
ignores both Experimental switches; finish teams started with Team briefing on before going back,
since their waiting members have no task there. Branches queued in strict order land as a plain
Land would, and compressed chats no longer open.

## v0.21.0 — 2026-12-10

New session rows with a details card on hover, every mesh host's sessions on the Agents board, and
a run of fixes for freezes and lost messages on a busy server. 47 commits on the main line since
v0.20.1 (25 merged branches). The highlights:

- **Session rows.** Rows in the sidebar have a new look: one lead mark, the composer's glyph at row
  size on the right with a dot per open alignment, a slim left column for a reply in progress and
  subagents, and a narrow time column. Each branch mark takes its state's tone, and a green double
  check counts the branches that have landed. A chat on a profile other than the default names it.
  **Settings → General → Session details on hover** (off by default, kept per browser) opens a card
  with the session's details when the mouse rests on a sidebar row.
- **Agents board across hosts.** The Agents board lists the sessions of every connected mesh host,
  as the session list does, with the same host filter shared by both.
- **Turned-off models stay out of sight.** A model you turned off is never named to an agent:
  delegation, the spec writer, team planning and the reviewer route around it, and Sova's notice
  says when a chat moved to its fallback.
- **Claude logins across devices.** A free login that its keeper Mac can't hand over reads "Stays
  on {device}" in the login picker and can't be picked, instead of a borrow that waits 30 s and
  fails; Settings → Accounts says the keeper couldn't hand it over, and why.
- **No lost messages.** A message you send while a chat's link drops is sent again once it is back,
  or handed back to its pane saying it may have arrived or wasn't sent; a Stop while the link is
  down hands back what that pane sent, so nothing you stopped runs after the reconnect.
- **Fewer freezes.** The session pane fetches only the transcript rows after the ones it holds, and
  a paged chat survives a fork, rewind or shell marker without re-reading the file. Background
  refreshes share four of the browser's connections so a click never waits behind them. The session
  list, spec drafts, gone worktrees and the merge queue's Ready list each read their files once, not
  over and over. On macOS, memory is weighed by its real footprint and the process table is read
  without blocking.
- **Smaller things.** An alignment card's Begin sends the go-ahead once nothing is left to answer.
  Read reports a page it can't read as a failure that names the fix. Lookbook designers get the
  run's pictures by name and role. Chips draw one shared shape in every code font. On macOS, a
  merge queue check that wants CPU goes first while the agents keep a quarter of it.

**Going back to v0.20.1:** nothing in your settings, chats or chat homes changes format; v0.20.1
runs as before. The hover card's switch is a browser setting v0.20.1 ignores.

## v0.20.1 — 2026-12-09

A quieter server at rest, Bun 1.4.4, Claude sign-in fixes, and a merge queue week with a landing
review. 30 commits on the main line since v0.20.0 (16 merged branches). The highlights:

- **Quieter when idle.** With nothing happening, the server now does close to no work: background
  jobs, project services, chat supervisors, schedules, tours, coding-session rows, project git and
  the session list follow events instead of polling every few seconds, and re-read a file only when
  it changed. Schedules run on one timer set to the next due time. A paused schedule comes back on
  its own once what paused it clears.
- **Bun 1.4.4.** Sova now runs on Bun 1.4.4; an update fetches it into the install's `.bun/`. A
  chat message over the 16 MiB cap is refused the same way on every connection.
- **Claude sign-in.** Sova reads the sign-in link newer Claude Code versions print (on its own
  line or as a terminal hyperlink). Settings → Accounts shows this device's standing for a login it
  holds, beside its account's limit from elsewhere, and the button beside a Sign in again chip says
  Open Settings.
- **Merge queue.** The Merge Queue tab has a week: branches landed, how many needed more than one
  Land, Land to landed, and how long cards waited on you, each opening to its branches. Ask the
  Setup chat how landing is going (**Review How Landing Is Going**) for a landing review built
  from the queue's counted history. A project may name the files it regenerates and the command
  that rebuilds them (Settings → Merge Queue shows them): a conflict only in those files then
  settles itself. The Setup chat starts calmly, with its instructions out of view (Show What the
  Chat Was Told). Fixes: no more false "Land again" cards, one request after a conflict, and
  Check Again, or a fix answered Fixed with nothing new, puts the branch back in line.
- **Sturdier.** One unreadable session no longer stops the message labeller's pass. A remembered
  worktree folder that is gone is looked up again. Merge queue cards never show an older view over
  a newer one.

**Going back to v0.20.0:** nothing in your settings, chats or chat homes changes format; v0.20.0
runs as before, on Bun 1.4.2. It ignores a project's regenerated files, so a conflict in them goes
back to being the branch's to fix.

## v0.20.0 — 2026-12-07

Sova's own web search, chats on your Google AI plan through Antigravity (experimental), a link menu
that opens a running copy's ports from your other devices, holding or going back to a chosen
release, and a merge queue you can switch off per project. 77 commits on the main line since
v0.19.0 (40 merged branches). The highlights:

- **Web search is Sova's own.** Chats search the web and read links with two tools Sova serves
  itself, **Search** and **Read**, in place of the `pi-web-access` add-on, which Sova no longer
  installs. Search needs no key or install. Read takes web pages, PDFs, YouTube videos, GitHub and
  images. A researched answer runs on this computer's Claude logins, or on your ChatGPT sign-in when
  Claude can't. A new **Settings → Search** tab shows where results come from and has one switch:
  a **local search service** Sova builds and runs in a Docker or Podman container (off by default),
  which takes over when the public search is busy. Chats started before the upgrade keep their old
  tool set without web tools; only new chats get Search and Read.
- **Antigravity (experimental).** With **Settings → Experimental → Antigravity (Google)** on, chats,
  workers and team members can run on your Google AI plan through Google's `agy` program (1.5.1 or
  later), installed and signed in by you. Off, the default, nothing changes and `agy` never runs.
  The **Slim tools** switch is gone from Experimental: every main chat now has the short
  `agent_ops` and `team_ops` tools.
- **Links.** Links in a chat open in your own browser from Sova's app window, and a link menu
  (right-click, or hold on a phone) offers Open Link and Copy Link. A running copy's **Open**
  buttons and port links open from another device too: Sova carries the port over Tailscale or a
  network you trust, and the menu offers one row per network.
- **Updates: hold a release.** **Settings → Updates → Update from** has **A specific release**: pick
  one of the 10 newest from a list, and Sova holds it (automatic upgrades stay off). You can move
  forward to it or, on an installed copy, go back to it behind a strong confirm that copies your
  settings files to `updates/before-<job>/` first.
- **Merge queue.** A project's queue can be turned off; it then lands nothing and offers no Land.
  The private names and secrets scan has its own setting. A branch is ready to land on its chat's
  done mark and exact git facts; a failing check reading in the chat is now a caution, not a hold.
  A typed "land it" counts only when the chat's saved conversation shows you typed it. A leftover
  git lock in the merge copy no longer stalls a run.
- **Lists and rows.** The session list loads faster on a cold start and after a restart. Rows on
  the Agents board and a project's Sessions tab share one look, with a context ring before the
  title and no model or worker line; the spend moves to the Activity column. **Needs you** starts
  collapsed, with one-line rows. Alignment cards link each question to its findings and steps.
- **Sturdier.** Sova's state files survive a crash or damage: a damaged one is set aside and
  reported, never read as empty. Dropped live connections on a phone reconnect when you come back
  to the page. Chat messages are capped at 16 MiB, and the composer keeps an oversized draft. The
  first page load is smaller. Making or widening a public link or session share needs your own
  click. The agents' CPU limit, when off, runs none of its parts, and on macOS it is offered on
  desktop installs only. Pairings take their note limit from Settings (80 each way by default).

**Going back to v0.19.0:** v0.19.0 installs `pi-web-access` again. Chats started on v0.20.0 have no
web tools there, and Antigravity chats can't send. The held release and the Search tab's switch are
ignored. Nothing in your chats or chat homes changes format. Back up `~/.pi/agent/sova/` first to
keep v0.20.0's settings as they were.

## v0.19.0 — 2026-11-27

Chat homes, Transport to another device, compression of old archived chats, extensions that can
propose mesh links and label the chat list, and answering a waiting branch right where the merge
queue shows it. 9 commits on the main line since v0.18.3 (5 merged branches). The highlights:

- **Each new chat has a home.** Every chat you start now keeps its conversation, its helpers'
  conversations and its records together in one folder. By default that folder is under
  `~/.local/state/sova/chats/`, not pi's `sessions/` folder, so `pi -r` and `pi -c` in a terminal no
  longer list new chats. Chats from before stay where they are and work as before. **Settings →
  General → Chats · this computer** has the **Chat homes** switch (on by default; off stores new
  chats as before) and a **Chats folder** row whose **Change…** moves every home to a folder you pick,
  such as one you back up. The move is checked and flushed to disk before Sova switches over. If
  that folder goes missing (an unmounted disk, say), Settings and the chat list warn you instead of
  showing a short list.
- **Transport a chat to another of your devices.** **Transport…** in a chat's ⋯ menu sends the whole
  chat to a paired device: its home, its code with every unfinished change, and its team. **Copy**
  leaves the original as it is. **Move** hands the chat over and leaves a Moved row, which offers
  **Move Back** for 7 days while nothing has happened there. A Transport agent gets the destination
  ready in its own sandbox: it installs only through the project's build tools and never changes a
  folder on your PATH. The dialog shows each step as it runs, with a Sending meter (MB, speed, time
  left), and the chat's header shows the progress too. Download caches and build output never
  travel.
- **Old archived chats are compressed.** In the background, Sova compresses every archived chat
  last active more than 60 days ago. It stays in the Archive, marked **Compressed**, keeps its row
  and can still be deleted, but it no longer opens. **Compress old archived chats** in Settings →
  General turns the automatic pass off; the first pass runs 10 minutes after Sova starts, so turn it
  off within those minutes of your first start on v0.19.0 if you want to keep opening old archived
  chats. Clean Up gains **Compress** for a range or a single chat.
- **Extensions.** An extension can propose a mesh link. Sova applies a proposal that only takes
  access away at once and asks you in its own dialog before anything that gives a computer more
  access, unless you let that extension link computers without asking. When the extension's code
  changes, that permission no longer counts. On the chat list (extension contract v1.21–v1.22), an
  extension can list people and add a person filter and a two-letter owner mark, and it can see who
  started a chat and who typed each message. `examples/extensions/team-bar` shows it all.
- **Merge queue.** You answer a waiting branch where the queue shows it. An answered wait's buttons
  stay gone until the card moves on.
- **Lookbook.** Designers can build a page in one go or in steps. The main chat can add or remove
  design skills until **Start** on the brief.

**Going back to v0.18.3:** v0.18.3 doesn't know chat homes. Chats started on v0.19.0, with their
helpers and records, disappear from its list until you upgrade again; nothing is deleted. Chats that
v0.19.0 compressed stay as `.gz` files, which v0.18.3 can't open. Back up `~/.pi/agent/sova/` and
your Chats folder first.

## v0.18.3 — 2026-11-26

Trusted networks on the Access page (a Networks card, a trust confirmation, pairing QR codes per trusted network, sign-in always asked there), and steadier tests.

## v0.18.2 — 2026-11-25

Fixes: the mode menu always offers Update, built-in profiles are editable and a save says so; a new chat says when the default profile couldn't be applied.

## v0.18.1 — 2026-11-25

Fixes: profiles never say "Off" and show no built-in profile while no account is connected; project cards draw one Copies pip per copy the limit allows.

## v0.18.0 — 2026-11-23

Release notes inside Sova, a merge queue that explains itself, a Private names and secrets check on
every push, a restart limit for running copies, and a new Context audit playbook. 18 commits on the
main line since v0.17.1 (10 merged branches). The highlights:

- **Release notes in Settings → Updates.** **Release Notes**, beside **Check Now**, opens every
  release's notes in the reading window, newest first. A release you haven't installed yet comes
  first, marked as not installed, and "You're on vX.Y.Z" marks the one you run. A successful upgrade
  now shows as one quiet line under the last check; only a failed or rolled-back upgrade shows a
  warning.
- **The merge queue explains itself.** One screen shows the queue's setup stage by stage, each run's
  plan beside what it actually ran, and each branch's history. **Landed** has a health summary, a
  search by branch across the whole history and **Show Older**. Flaky tests are listed across
  landings. A rerun counts a test as flaky only when its report shows that test ran and passed.
  **Clean Run** checks a commit again from nothing. Each run has an **Activity** list of what
  happened to it and why, and your answer to a decision shows as **You answered**.
- **Private names and secrets, before anything is pushed.** Every run that pushes ends with a scan
  for secrets and private names. This includes branches landed by request or by push, and a first
  push to a new remote. A hit holds the branch for you: **Allow**, **Send Back** or **Ask the Merge
  Thread**. When the scan can't look, the push is held with the reason.
- **Merge queue for any project.** A project's folder rules now live in the `merge` section of
  `.sova/project.json` (`merge.rules`: which paths set off which extra checks). Sova applies them
  at the start of every run. A check may run in its own folder, with its own variables and a test
  report (JUnit XML or TAP). The merge copy handles submodules and Git LFS, a branch can land as one
  commit (`merge.squash`), and the queue's words name your project's remote when it isn't called
  `origin`. The review kit can name its model, effort, passes and time limit. A project can let the
  reviewer fix what it finds; a reviewer with a shell or fixes runs only under full sandbox
  enforcement.
- **Running Copies: a restart limit.** A service that keeps crashing is restarted only up to its
  limit. While it retries, it shows **Restarting**; once Sova gives up, a fuller **Failed** block
  says why. The Running branches list reads the same way.
- **Playbooks.** A new **Context audit** playbook (`/context-audit`) lists what a project loads:
  context files, skills and the references between them. It finds contradictions, broken links,
  orphans, repeats and heavy skills, reports in the chat, and fixes only what you pick, on a branch
  it never lands. The Playbooks dialog lists This project, then Yours, with Sova's own folded
  behind one row. The **Spec review** and **Marketing** playbooks are gone. A campaign in the A/B cycle can
  now close as "baseline kept".
- **Smaller changes.** New chats open without waiting for their MCP servers to list their tools.
  Three or more "Paired with" lines fold into one, with **Show All**. Spec search treats a topic
  split into parts as one topic.

**What you may need to do:** If you used the Spec review or Marketing playbooks, copy them from
v0.17.1 (`playbooks/spec-review`, `playbooks/marketing`) into your project's `.sova/playbooks/` to
keep them. Projects still keeping their merge-queue, release, review, request or project-setup
files in `.sova/playbooks/` are still read there in this release.

Going back to `v0.17.1` (`SOVA_REF=v0.17.1`) hasn't been tested on this release. v0.17.1 refuses a
`.sova/project.json` that uses any of this release's new `merge` keys (`rules`, `remote`, `squash`,
`reviewFixes`, or a check's `perSelector`, `cwd`, `env`, `report`, `rerunTest`): that project's
running copies, merge queue and releases stop until you remove those keys. It also ignores the
queue's event history, flaky-test list and health summary. Sessions and settings are untouched.

## v0.17.1 — 2026-11-20

Release with Options and Cancel Release on the Releases tab, Lookbook designs on share links, and Regenerate Title in the session menus.

## v0.17.0 — 2026-11-19

Public links that work with no setup, a Time Spent tab, dry runs for branches that change the merge
checks, one switch per context file and skill, and a calmer server under load. 58 commits on the
main line since v0.16.0 (30 merged branches). The highlights:

- **Public links on Cloudflare Free.** With no public address set, every link Sova makes (session
  shares, hand-offs, tours, previews) goes out through a free Cloudflare Quick Tunnel, with no
  account. The first one needs your one-time **Turn On** in Settings → Public links (or on the
  prompt a share screen shows); until then a link is made but isn't public yet. Each previewed app
  gets its own tunnel, and a tunnel that is up but not yet reachable says it is still coming online.
  When a Free address changes, the Shares page and the Share sheet name the sent links that no
  longer open, with **Copy New Link**. Settings → Public links has one list of where links open, in
  sections; picking **Off** there now turns sharing off entirely (the Share buttons hide). An
  Account token you paste replaces the live one only once its check passes.
- **Time Spent tab.** The Agents page has a new **Time Spent** tab: your own time and messages, the
  agents' time (time waiting on workers shown apart), by project and top sessions, over a range you
  pick. Tool runs are timed from now on, and a deleted session's hours stay in the totals.
- **Dry runs.** A branch that changes the project's merge checks, release checks, deploy targets or
  a service a check needs gets a dry run: its new checks run on its exact commit in the merge copy,
  and nothing lands. It shows wherever the branch and the queue show (**Needs a dry run**, **Dry run
  running**, **Dry run passed**…), with a **What's a dry run?** explainer. A Land on such a branch
  runs its dry run first and lands by itself once it passes.
- **Context files and skills: one switch per item.** Approve and Disallow are gone: each context
  file and skill is one switch, kept per folder, on the setup card, the project's Context Files and
  Skills cards and a folder's list, with a switch per group and **Undo**. Settings → General's
  switch is now **New context files and skills start on** (on by default); off, an item you haven't
  set stays off, marked **New**, and nothing ever holds Send. A chat no longer picks up context
  files at or above your home folder, and skills and instructions in subfolders are found only
  inside a git repository or a Sova project.
- **Playbook cards.** The chat showing a playbook's card can set its values (members' models and
  efforts, optional members, notes, stops), each marked **From the chat**. A chat opens on its card,
  and Jump to Latest never covers it.
- **Running Copies.** **Set Up with a Chat** and **Change Setup…** open one standing Project verbs
  chat per project, with **Start Fresh…** in its head. A copy's row offers Start, Stop, Logs and
  Teardown; Apply and Reset leave the page. Archiving a project waits for its running copies.
- **Lookbook.** A redesigned Setup card: an editable request, one row per model with its own effort,
  Hide and Show for providers, and your chat can change the open card. The Creative Director reads
  each saved page and can look at one view at one width; on a phone the chat folds to a bar.
- **A calmer server.** When every core is busy, Sova's server now gets the larger share of the CPU
  over the agents. Settings → General has a new **Limit agents' CPU** switch, off by default, to cap
  all agents together at a number of cores.
- **Project page and sessions.** Sidebar session rows have a right-click (or touch-and-hold) menu. A
  ready branch's name on the Sessions tab opens its Worktrees row in a popover, and Ready to land
  lists New Coding Session branches. Dropped and done alignments fold to one line and show on the
  Timeline. A press outside a context menu closes it at once.
- **Smaller changes.** Chats' replies follow one shape: a quick question gets a line or two, a bigger
  job a short summary then the full report. The composer's **+** lists only this chat's four
  actions; **Ctrl/⌘+K** goes back to the browser, and undo is **Rewind** in the Timeline. Sova runs
  every chat's modes itself, so the Experimental "Sova runs chat modes" switch is gone, and the
  plain pi terminal has no modes. Sova runs on pi 1.5.2. A project's config for Sova's own chats
  (merge queue, release, review, request, project setup) moves from `.sova/playbooks/` to
  `.sova/playbook-config/`; the old folders are still read until v0.18.0.

**What you may need to do:** To use public links, press **Turn On** once in Settings → Public links.
If you had saved Off there before, it now reads as Free; pick **Off** again to keep sharing off. If
a project keeps its merge-queue, release, review, request or project-setup files in
`.sova/playbooks/`, move them to `.sova/playbook-config/` before v0.18.0. If you used Ctrl/⌘+K for
Sova's command list, use the composer's **+** instead.

Going back to `v0.16.0` (`SOVA_REF=v0.16.0`) hasn't been tested on this release. v0.16.0 doesn't
know the agents' CPU limit (a limit you set stays until logout or reboot), the Time Spent records or
the Free tunnel's Turn On, and doesn't read `.sova/playbook-config/`: a project whose config lives
only there loses it until you copy it back to `.sova/playbooks/`.

## v0.16.0 — 2026-11-12

Lookbooks that use your design skills and pasted screenshots, a recall tool for memory chats, one
shared folder per chat for its workers, and approvals that answer at once. 11 commits on the main
line since v0.15.0 (6 merged branches). The highlights:

- **Lookbook: the Creative Director.** The Lookbook's coordinator is now called the **Creative
  Director** everywhere you read it: the Setup dropdown, **Start Creative Director**, its questions
  and **Open Creative Director** in the Gallery tab.
- **Lookbook: design skills.** A Lookbook loads no skill and no project file by itself. Name a design
  skill to your chat ("use the brand skill", or a folder holding a `SKILL.md`) and Setup lists it
  under **Design skills**; one that can't be found becomes a question on the brief. The Creative
  Director reads them (it can also read files you point it to, but writes and runs nothing), picks
  which ones the designers use, and the brief's **Design skills** line shows that choice. A designer
  reading its skill says **Reading the design skill** on its tile, and the estimate counts it.
- **Lookbook: screenshots.** A screenshot you paste joins the Lookbook's images as a **Screenshot**,
  with up to 8 colours measured from its pixels and **words for designers** (its feel and what each
  colour is for), which you can change with **Edit Words**. Before Start, each ticked screenshot needs
  **Rebuild This Screen** (designers that read pictures get it attached, up to 4 reference pictures a
  design) or **Just Its Feel** (words and colours only). Images attached when you ask for a Lookbook
  now join the run and show in Setup's image row.
- **Memory: recall.** Every memory chat has a new **recall** tool that finds earlier messages by their
  words, closest match first, each dated in your local time; zoom and date show the same local dates.
- **One shared folder per chat.** A chat and its workers now share one folder, outside the project,
  for briefs, reports, alignment files and team handover notes. A write-only worker gets its own
  private `/tmp` and private mise and pnpm state, and a confined worker is told what it can reach.
- **Approvals answer at once.** On a new chat's setup card, **Approve** and **Disallow** show their
  answer immediately with no jump, and Send waits only for answers still being saved.
- **Smaller changes.** Test runs no longer write outside their own scratch folders.

**What you may need to do:** Nothing. To give a Lookbook a design skill, name it to your chat when
you ask for the Lookbook.

Going back to `v0.15.0` (`SOVA_REF=v0.15.0`) hasn't been tested on this release. v0.15.0 doesn't know
a run's design skills or screenshot words, so an open Lookbook loses them there; chats' shared
folders stay on disk, unused.

## v0.15.0 — 2026-11-11

Skills and context files you decide on per project, a Context tab that shows which skills a chat and
its workers actually read, and a merge queue that keeps every finished entry. 53 commits since
v0.14.0. The highlights:

- **A project's Skills and Context Files.** The project page's Settings tab has two new cards,
  **Context Files** and **Skills**, listing everything a chat in the project (its folders and its
  worktrees included) could load. **Disallow** keeps one out of new chats; open chats keep what they
  have. A folder that is no project has the same lists, from a new chat's setup card (**Edit Folder
  List**), and so does the Overseer's folder.
- **Ask first, if you want it.** Settings → General has one new switch, **Allow context files and
  skills without asking**, on by default, so nothing changes until you turn it off. Off, anything you
  haven't approved stays off: a new chat lists what waits ("{n} to approve for this project"), with
  **Approve All**, **Disallow All** and a button per row, and holds Send until you decide. A skill or
  file that changes after you approved it is marked **Changed since you approved**. Each chat's list
  is fixed at its first message, and its workers get the same one. Turning the switch back on is your
  own page's click only.
- **Which skills were read.** The Context tab's Whose context has a new **Everyone** view: every
  skill this chat and all of its workers opened over the whole history, most opened first, with a
  sheet per skill naming the chats that opened it, and the skills offered that nobody opened.
- **Merge queue history.** Every finished entry is now kept for good in a per-project history on
  this computer, so `merge.status` and `merge.logs` still find an old entry after it leaves the
  view. Each run's copy of the branch's drafts is deleted when the run ends.
- **Quieter, faster.** Repeated identical timeline markers fold into one row ("coordinator finished
  ×31" with its time range). The session list is built once and kept until something in it changes;
  the session feed is serialized once for every window; chats untouched for 30 days let go of their
  scan memory; refreshing a project page no longer adds "Git was checked" history lines when nothing
  changed.
- **Smaller changes.** A group's pane menu says **Archive** where it said Eliminate.

**What you may need to do:** Nothing for most installs: with the new switch on (the default), every
context file and skill loads as before unless you disallow it. To be asked first, turn **Allow
context files and skills without asking** off in Settings → General.

Going back to `v0.14.0` (`SOVA_REF=v0.14.0`) hasn't been tested on this release. v0.14.0 doesn't know
the approval list or the switch, so every context file and skill loads again, disallowed ones and
chats started in asking mode included; the decisions stay in their files and return if you update
again. The merge queue history stays on disk, unread.

## v0.14.0 — 2026-11-10

Lookbooks, Discard Branch, `!` commands in your own zsh, and a Claude model list that keeps itself
up to date. 266 commits since v0.13.0. The highlights:

- **Lookbook.** With vis on, ask a chat for a Lookbook ("a Lookbook of my pricing page, all Claude
  models") and several hidden design sessions each build a complete prototype of one page, each in
  its own style, on the models you tick. **Lookbook · Setup** picks the models, a coordinator, a
  Style (20, in 5 families) and a Layout, and how each link you paste is used. The coordinator
  writes a Design Brief with its questions; after **Start**, the pages draw live side by side on
  the card and in the session pane's new **Gallery** tab, labelled A, B, C so you can refine, talk
  to and combine them by name. Back, Forward and the address follow the design you have open. An
  ordinary "mock up a login page" still gets a quick drawing.
- **Discard Branch….** The last item of the Land ▾ menu, on Ready rows and in a chat's Worktrees
  list, throws a branch away in one step: its folder, the branch itself, its drafts, and the chats
  idle in its folder, which are archived. It checks first and lists exactly what goes (commits the
  target doesn't have, each kind of file, drafts, folder, chats), says no backup is kept, and asks
  again if anything changed before you confirm. A chat still running there, or a branch checked out
  in two folders, is refused with the reason.
- **Shell mode runs in your zsh.** When your login shell is zsh, a `!` command from the composer
  runs in zsh with your profile and `.zshrc` (or `$ZDOTDIR`'s) loaded first, so your aliases and
  functions work; their output stays hidden. The sandbox loads the same setup. The agent's own
  commands are unchanged, and any other login shell runs as before.
- **Claude models follow Claude Code.** Sova reads Claude Code's own model table at each start and
  remembers it, so a new Claude model appears in every picker (Profiles, the Overseer, Summaries,
  Session titles) with no restart, and a model Claude Code drops leaves the pickers. Settings says
  when it shows the last list it could read. Fable 5.2 is built in; Fable 5.1 becomes previous.
- **Subfolder skills and Claude skill folders.** Skills in a project's subfolders are offered as
  the agent starts working there, for Claude Code chats and workers as well, and skills in Claude's
  own skill folders are found too. The Context tab's **Skills offered** sheet counts partly read
  skills on their own and lists them after the read ones; a skill marked Manual only says so under
  its name.
- **Worktree rows tell the truth.** Rows, the Ready list and Land all use one answer to "is there
  anything of this branch's own left to land?", read against the branch the project actually lands
  on, so a project whose target isn't named master or main reads right: Ready only when truly
  ready, Landed only while nothing is left, Drafts to land when only drafts remain. Finished rows
  offer **Remove**.
- **Smaller changes.** A Setup proposal's chip in Needs you says where the proposal stands, so it
  no longer says Ready while a trial runs. Discard Branch's confirm spans the whole row.

**What you may need to do:** Nothing for most installs. Automatic worktree cleanup ships switched
off ("Automatic cleanup is switched off for now."): finished worktrees stay until you press
**Remove**, and Land never waits for a cleanup rehearsal. Setting `SOVA_RETIRE=on` for the service
opts in; when it does, landed branches are kept unless Settings → Merge Queue → **Delete branches
when cleaning up** is on.

Going back to `v0.13.0` (`SOVA_REF=v0.13.0`) keeps your settings and sessions. Lookbook designs
stay in their chats' files but don't show there, and the remembered Claude model list is ignored,
so the pickers fall back to v0.13.0's built-in list.

## v0.13.0 — 2026-11-09

One Profiles tab for how a chat starts and which models it uses, a merge queue that gets fixes made
by the branch's own chat, and charts you can look at in other ways. 191 commits since v0.12.0.
The highlights:

- **Profiles.** Settings → Profiles replaces the Subagents tab and is the one place profiles are
  listed and edited. A profile now has two parts: **When a Chat Starts** (modes, tools, a first
  message) and **Models** (the chat's own model and effort, and its helpers). A chat can switch its
  whole Models part at any time from the mode menu, or from the usage-limit row when a provider runs
  out. It either all switches or nothing does, and it waits for a running reply to end. Each
  computer has one default profile, set with **Make Default**. It decides everything a new chat
  starts with, and replaces the separate default modes, new-session model and default subagent
  profile.
- **The merge queue fixes more by itself.** After your Land, a failing check, a conflict or a review
  finding that belongs to the branch goes back to the branch's chat as a request. The chat answers
  Fixed, Needs you or Can't, and the branch goes back in line by itself, up to 3 tries. Your one
  Land covers those fixes. You are only stopped for your own decisions, on the branch's card.
- **Review cards and the Merge Queue tab.** A blocking review now shows as a Review found issues card
  in the chat that has to fix it, with the reviewer's whole report, and Landed keeps the review's
  notes. The Merge Queue tab shows Checking now and Waiting on every tab, over tabs for Ready to
  land, Needs you, With its chat, Landed and Queue chats. Each tab has its own address, so reload
  and Back keep it.
- **Charts.** A chart in a chat or a share can be switched to another view (Bar, Line, Parts and
  more, where they fit its data), with Log, Sort and % toggles, kept for the tab. **Copy** on a
  drawing now copies it as a picture while the drawing shows, and the source while Source is open.
- **Teams.** Every team now gets Sova's coordinator and monitor. Team members follow Delegate's four
  work kinds, so a member named with a kind runs on your profile's model for that kind. A team's
  question now reaches its chat at once, and ends the chat's wait for the team.
- **Which branch, which project.** Each branch row in a chat has a line naming its project and where
  it merges; tap it for the exact folders. Land's confirmation, the queue card and request cards name
  the project too.
- **Smaller changes.** A project card's Copies row draws one pip per place (running, stopped, used
  elsewhere or free), so it no longer looks like there's room when there isn't. The Context tab says
  Partly read, with the line count, for a skill that was only skimmed. The Settings dialog is bigger
  on wide windows and no longer slides inside its frame when you click a switch low in a long list.
  Tab strips fade at an edge only while tabs are hidden past it, in Firefox too.

**What you may need to do:** Look for Settings → Subagents under **Settings → Profiles**, in a
profile's Models part. **Make Default** replaces saving a default in each place, and a model you pick
in a new chat's composer no longer becomes the default; until you choose one, your saved defaults
keep working as they are. The Settings switches for a team's coordinator
and monitor are gone. Land, a decision's answers, Cancel and Remove from Queue now pass only from
your own page in Sova or your own words in the branch's chat, so a script or a card's command that
pressed them is refused.

Going back to `v0.12.0` (`SOVA_REF=v0.12.0`) keeps your settings, profiles and sessions. Sova also
writes your chosen default into the older settings, so it carries over. The Models part's own model
for a chat has no effect there, and the Subagents tab comes back in place of Settings → Profiles.

## v0.12.0 — 2026-11-07

Light, Dark and Auto themes, an Extensions tab in Settings, Time Spent for each chat, shell mode
in the composer, and Sova running chat modes itself. 329 commits since v0.11.0.
The highlights:

- **Light, Dark and Auto.** Settings → Themes now has Appearance at the top: Light, Dark or Auto,
  where Auto follows your system and switches with it, no reload. Pick one dark theme and one light
  theme from two lists shown as card grids, Dark first. A pick takes effect at once in the list
  that's showing. Each pick is saved per browser and painted before the first frame, so a reload
  never flashes the other theme. Open tabs follow a change made in another tab, fonts and text size
  included.
- **Settings → Extensions.** A new tab lists this computer's extensions, one state per row
  (Waiting for You, Changed, Running, Stopped and the rest). **Add Extension** picks a folder.
  Nothing runs until you approve it after a Review. Sova starts each extension's program itself and
  offers Start, Restart Program and View Log. When an extension's code changes, its page goes off
  until you approve the new version. A message an extension sends shows its name badge, and an
  extension can never act as you.
- **Time Spent.** The session pane has a Time Spent tab, between Usage and Context. It shows how
  long you've been with the chat and how long its agent has worked, split into Reading, Typing, Dictating, Reviewing
  Changes and more, with a line per alignment. With **Label your messages** turned on in Settings →
  Decisions (off by default), each message you send gets a label (Specifying, Directing, Reworking,
  Asking), and **Your Messages** shows where your time went.
- **Type anywhere, shell mode and Esc.** Typing a character while focus isn't in a text field puts
  it in the composer, at its caret; nothing is sent. Type `!` in an empty composer to switch it to
  shell mode: the line runs as a command in the chat's folder instead of going to the model, and
  Send reads Run. A running command shows in a bar with Show Output. A plain **Esc** in the composer
  now stops the reply, like Stop, and leaves what you've typed alone.
- **Chat modes.** Sova now runs chat modes and minor modes itself. Settings → Experimental has the
  switch, **Sova runs chat modes**, on by default; turn it off to go back to the old way. Spec is now
  an ordinary minor mode you turn on or off in a project chat's mode menu. Mode commands such as
  `/mode delegate` are typed in a chat's composer and Sova answers them; you can keep personal modes
  of your own in `~/.pi/agent/sova/minor-modes/`. Sova no longer supports modes in a pi terminal session.
- **Merge queue.** The merge thread runs read-only in a sandbox. Restarts, live checks, conflict
  fixes and test runs are done by Sova for it. The merge thread's chat has a Run Logs chip with its
  size and Clean Logs… (asks first). Removing a worktree now keeps it when it holds something git
  can't bring back, such as an ignored file or a nested repository, and offers Remove Anyway.
- **Smaller changes.** Home's project cards show memory as one bar: chats and running copies
  together. A message typed before a new chat has connected is sent, not lost. Only chats whose
  project has a running-copy setup are offered the project tools. The Context sheet keeps loaded
  rows when its list is long. Worker reports after a reload or a gap now arrive once and in full.
  The Docs explain that each chat runs in a process of its own, and new Docs pages cover Themes and
  Sova extensions. A contributor guide is in the repo.

**What you may need to do:** Esc in the composer now stops a running reply. Switch modes in a Sova
chat: Sova no longer supports `/mode`, `alt+m` or the mode launch flags in pi's terminal. Extensions you already
had are approved once at the first start. After that, an extension added or edited outside Settings
→ Extensions waits for your Review. Your theme choice carries over as your Dark or Light pick.

Going back to `v0.11.0` (`SOVA_REF=v0.11.0`) keeps your settings and sessions as they are, with
three costs. Each browser goes back to the built-in Dark theme until you pick one again. Extensions
that Sova was starting from their folder no longer have their program started. Time Spent figures
and message labels are kept, but v0.11.0 doesn't show them.

## v0.11.0 — 2026-11-06

A Setup chat for your project's pipeline, reminders and jobs that don't need a tab open, a new Home,
and OpenAI sign-in. 352 commits since v0.10.2. The highlights:

- **Set up with a chat.** A project's merge queue, releases and deploys are now set up by one
  standing Setup chat per project, in its own worktree. It reads the project, asks what it can't
  find, and proposes the checks on a branch. A trial of that exact commit must pass before you can
  Land or Merge Branch it. **Set Up with a Chat** replaces the old form: Initialize, Try It on Main
  and Save Checks are gone. Any other chat's branch that changes the same setup follows the same
  rule.
- **Nothing waits on a tab.** A chat's reminder now fires with no tab open, and Sova brings the chat
  back for it. Background jobs outlive the chat that started them, and a job's end wakes its chat.
- **A new Home.** Projects come first, as a grid of cards with icons, each with what needs you, its
  chats, its running copies and what's in progress.
- **The landing bar.** A branch's progress through the queue sits in one row at the foot of the
  sidebar, with its step count, a hover card and a detail panel. On a phone it's one strip.
- **Merge queue.** Settings → Merge Queue shows every setting for each project. Checks reuse passes
  from identical code, so landings go faster; the Reuse passes from identical code setting turns
  that off for a project, and a release always runs in full. Sova makes each conflict's scratch copy
  itself and removes it. Landed spec drafts stay in their branch's folder and read as landed. After
  landings the merge thread restarts Sova once the queue is idle, so a landed change goes live on
  its own.
- **Needs you.** Every chat's row has a × that dismisses it on all your devices until that chat has
  something new. Guesses from a chat's last reply now sit in their own group, **Maybe waiting on
  you**, and never send a phone notification.
- **Accounts.** Sign in to your ChatGPT subscription from Settings → Accounts, which now has one tab
  per provider. Each API key is checked before it saves, with Show, Test and Remove. Ollama Cloud's
  model list is checked daily (or with Check Now), and its included credit is on the usage glance.
- **The Overseer.** It can pair two chats, which then send each other short notes between turns.
  Chats Sova names itself, such as a merge or release chat, keep a fixed name.
- **The mesh.** A copied or moved `peers.json` now keeps the mesh off, so a copy of Sova can't pose
  as the original. The Mesh page says why, and **Reconnect Here** turns it back on when the move was
  yours. Mixed versions are refused writes in the areas where they don't match.
- **Smaller changes.** The Context tab has one row per item with a drill-in sheet, and shows each
  skill's read state. Settings forms keep focus while you type. On a Mac, dictation gives up on a
  mic that never starts after 10 seconds, and Sova's window starts through macOS's launcher so the
  mic permission is the browser's own. The installer runs on your own tools when a mise shim is on
  your PATH. New Docs pages cover Usage, Teams, Merge queue settings and Release settings.

**What you may need to do:** if the mesh goes off after you moved or restored Sova's state folder,
press Reconnect Here on the Mesh page. A project not set up yet now starts from Set Up with a Chat.

Going back to `v0.10.2` (`SOVA_REF=v0.10.2`) keeps your settings and sessions as they are, with two
costs. A project where you turned Reuse passes from identical code off has `"reuse": false` in
`.sova/project.json`, which v0.10.2 refuses as an unknown key: remove that line first, or the
project's file won't load there. Reminders and jobs need a tab or a running chat again, and rows you
dismissed in Needs you come back.

## v0.10.2 — 2026-11-05

Branch summaries in the merge queue, a Land that asks first, and Tailscale on a Mac with no
setting. 27 commits since v0.10.1. The highlights:

- **Branch summaries.** Once a branch reads Ready to land, its row in the Merge Queue tab and in the
  Worktrees rows (the composer's dialog and the session pane) gets up to five plain bullets saying
  what it does, written in the background by the model Settings → Summaries names. Rows now lead
  with the owning chat's title, then the branch, then the bullets. A summary that failed offers Try
  Again; one from an earlier commit says so.
- **Land asks first.** Land opens a short confirm in the row ("Land <branch>?", how many commits go
  to the queue), with Not Yet and Land <N> Commits. Escape or Not Yet backs out. Land Without Its
  Specs… uses the same confirm. The Worktrees dialog is tighter and fits the Fold, and every row
  action keeps its button's own size.
- **Tailscale on a Mac.** Add Peer by name, Find Hosts and the peer listener now work on macOS with
  no setting: Sova finds the tailscale.com app, the App Store app or Homebrew tailscaled on its own,
  and each problem it hits says what to do (start tailscaled, use an administrator account, Allow
  the firewall prompt). `SOVA_TAILSCALE_SOCKET` still wins when set. The mesh guide covers it.
- **Smaller fixes.** The Overseer's Ideas count leaves out dropped and done ideas. A branch whose
  landing specs are still being checked stays held instead of dropping out of the queue.

Going back to `v0.10.1` (`SOVA_REF=v0.10.1`) keeps your settings and sessions as they are; v0.10.1
ignores the stored branch summaries, and Land goes back to queueing without a confirm.

## v0.10.1 — 2026-11-04

Create mode, Upgrade in Settings working again, and a Release Note for each release. 270 commits
since v0.10.0. The highlights:

- **Upgrade works again.** On v0.9.0 and v0.10.0, Upgrade in Settings fails ("Cannot find module")
  and changes nothing. Run the install command once to reach v0.10.1; from here on, Upgrade in
  Settings works again.
- **Create, a third major mode.** Pick **create** in a chat's mode menu and say what you want Sova to
  do differently. The chat finds the supported way (a setting, a skill, a profile, a tool, an
  extension, the project's checks or releases, your other computers) and offers it, recommended
  first, with what it reaches and who approves it. It works like Delegate, with the same subagent
  profiles, and never changes Sova's own code. Settings changes come as cards you Apply, or go on
  a branch you Land. The new Extending Sova docs list the same topics, each with a guide.
- **Cards you Apply.** A Sova-wide settings card applies all or nothing, or says exactly what took
  effect. Its rows read as words, not raw JSON. A card held by a checking branch or a release says
  which one. Another computer can be paired, and mesh access set, from a card.
- **Your click stays yours.** Restarting and updating Sova, trusting cards to act, and going back
  past a sandbox raise each need your own click in the page. A script or another chat can't stand
  in for it, and neither can a header relayed from another computer.
- **Releases.** A **Release Note** button beside Start Release saves instructions for the next
  release ("Release as 0.10.1", "skip docs"). A started release shows the note it got and who asked
  for it.
- **Merge queue.** A settings read during a landing no longer pauses the queue. On the run page,
  open logs stay open, and actions and checks line up.
- **Smaller changes.** A drawing's frame is no longer white on a dark theme. A re-run of the
  installer on macOS leaves the installed Sova app alone. Every chat Sova starts knows its own
  server's address on any port, so land and merge reach the queue. New Docs pages cover the merge
  queue and Releases.

Going back to `v0.10.0` (`SOVA_REF=v0.10.0`) hasn't been tested on this release. v0.10.0 doesn't
know the create mode, so a settings file or profile that names it is refused there, and a saved
Release Note is ignored. Upgrade in Settings won't bring you forward again from v0.10.0: run the
install command.

## v0.10.0 — 2026-11-04

A merge queue that lands every branch, releases cut from Sova, MCP servers for every chat, and a
Context tab. 262 commits since v0.9.0. The highlights:

- **The merge queue.** Land (the composer's worktrees control, the session pane, the project's new
  Merge Queue tab, or "land it" typed in the branch's own chat) puts a branch in its project's
  queue. The queue merges it onto the newest main branch in a copy beside the project, runs the
  checks the project declares, lands exactly the commit it tested and pushes it. A failure goes back
  to the branch's chat as one card with Land This Commit Again and Remove from Queue; a failure that
  can't be pinned on the branch reads "Can't tell whose failure · waiting for you", with Land
  Anyway. A merge thread chat per project notes each landing and judges conflicts. Set the queue up
  once from the Merge Queue tab (Try It on Main, then Save Checks) and adjust it in Settings → Merge
  Queue; until then Merge Branch merges as before.
- **Releases.** A project's Releases tab starts a release chat that picks the number, writes the
  notes and makes the release commit; the queue runs the release checks, and you Publish (the tag,
  the moved channel and the push in one step) or Withdraw. Set Up Releases proposes a project's
  release setup. A copy following a withdrawn release is told so in Settings → Updates and offered
  the release its channel is back on.
- **MCP servers.** Settings → MCP Servers adds a server by address, command or a paste from another
  tool; Add and Check lists its tools, and every ordinary chat can use them, on pi and Claude Code
  models alike. A project can declare its own.
- **The Context tab.** A chat's detail pane shows what fills its context window and what each part
  costs, with its instruction files opened in a shared reader.
- **Branch status in the session list.** Each row shows its chat's branch status, replacing "N of
  M".
- **macOS.** The installer installs Sova as an app (Chrome, Chromium, Brave, Edge or Vivaldi) with
  its own Dock icon and a title band of its own; `--no-app-entry` leaves it out.
- **Overseers.** The Overseer runs the extension commands marked for it; adding, archiving and
  unarchiving a project happen on your typed word, with no card; a project overseer can read its
  project's git history and its server log. Quick actions no longer raise the phone keyboard.
- **Costs.** The Costs and Usage tabs split New input from Cache reads, and a model's row opens to
  where its cost went.
- **Smaller changes.** Settings → Alignment has an Eagerness choice (Eager by default, or Careful);
  a queued message stays removable until the agent takes it; Delegate starts a team when asked, or
  when parts depend on each other; tapping a flow drawing's shape only highlights it; the sandbox
  cleans its private cache copies on its own (`/sandbox clean` runs it now); the session list does
  far less work per refresh.

### Removed

- **Landing cards and the merge captain.** Land through the merge queue replaces them; Not Yet holds
  saved under v0.9.0 are dropped.
- **The codemode minor mode.** It is gone from the mode menu, profiles, automations and the
  Overseer's coding sessions, and a settings file that still names it is refused as an unknown
  mode. Experiments showed no gain in quality, cost more, and the agent never chose it on its own.
  An old chat's script calls now show as ordinary tool steps.

Going back to `v0.9.0` (`SOVA_REF=v0.9.0`) hasn't been tested on this release: the merge queue's
records, release records and MCP server settings are new stored data that v0.9.0 doesn't read, a
branch waiting in the queue doesn't land there, and a settings file can't name codemode again.

## v0.9.0 — 2026-10-26

A new owner page, dependable landings, a waiting badge in the composer, and git that cleans up
after itself. 149 commits since v0.8.0. The highlights:

- **The owner page, redone.** Sova's mark with a light/dark toggle, the org as its title, instant
  send, paged chats, and Conversations on Home. Owners can close and reopen their own requests, and
  the Project Assistant does it on their yes, says what's new, and labels each version plainly.
- **Landing you can rely on.** Land It lands the exact commit it showed; a newer commit replaces
  the card ("Replaced by a newer commit"), and offer cards appear in Needs you. Typing "land it" in
  a branch's own chat is your go-ahead too. Merge-ready schedules wake as soon as a branch turns
  Ready to land.
- **One waiting badge.** Messages waiting for a busy chat show as one badge in the message box,
  with a Waiting on you dialog; every typed message is a steer, and messages sent while a chat is
  busy land together.
- **Git looks after itself.** Projects get git's scheduled maintenance, a killed cleanup's locks
  are recovered, and the new session card shows the git folder's size and when cleanup is stuck.
- **Memory size moves to Settings.** Summary size is set in Settings → Memory, no longer in the
  mode menus.
- **Drawings and tours.** Flow drawings draw questions as hexagons, never cut words, and a shape
  can be tapped to follow it; a tour shows one card per chat, and Next and Back never freeze it.
- **Sidebar.** A group's guide line collapses it, and the list keeps its scroll position.
- **Smaller fixes.** Review Changes reads a removed worktree's commit from another folder; the
  site deploy refuses to run without its hero video.

Going back to `v0.8.0` (`SOVA_REF=v0.8.0`) hasn't been tested on this release: a summary size set
in Settings → Memory is new stored data that v0.8.0 doesn't read.

## v0.8.0 — 2026-10-24

Feature request chats, a team inbox, Landing cards for the merge captain, and a quieter Sova when
idle. 212 commits since v0.7.0. The highlights:

- **Feature request chats.** The Project Assistant can open a planning chat with an owner about
  what they asked for; Needs you lists the agreed plan as its own item and names who opened the
  chat. The Project Assistant has one host-wide default model, which an org can override.
- **The Project Overseer sets up the whole project.** It proposes changes on a Settings change
  card; you apply them, and All settings keeps a history with Undo.
- **Landing cards.** When a branch is Ready to land, Sova shows its session a Landing card: Land It
  is your go-ahead for that exact commit, Not Yet holds it. An owner's READY alone never lands a
  branch.
- **Team inbox.** Each team member has an inbox on the Session detail pane; Sova's notices and
  handovers arrive as items, and fewer team starts fail. Members keep their inbox at zero: a reply
  closes an item, the team screen shows what closed automatically, and reports list what was left
  open.
- **Teams keep running when a model runs out.** A coordinator or monitor that fails at runtime moves
  to its fallback model; only real out-of-usage marks a model out, short-window quotas count as rate
  limits.
- **Clearer decisions.** One turn card per finished turn, alignment questions carry a stakes chip,
  Needs you names the kind of wait, and worker rows show Untested when a report ran no checks.
  Alignments default to the Project manager writing style.
- **Markdown in place.** Markdown blocks render in the chat, with a View Rendered viewer, and a
  context file's or skill's name on the Setup card opens it.
- **Costs.** The Costs tab and a session's Usage tab show the cache hit rate, and By project groups
  folders into projects.
- **Composer +** opens the Commands palette, led by this chat's own actions.
- **Quieter when idle.** The session list, attention and Overseer state are pushed on change
  instead of polled every few seconds, so an idle Sova uses far less CPU.
- **Project copies.** The copy limit counts running copies and is set per machine on the Branches
  tab; port numbering comes from the main checkout's saved definition, and workers can run their
  own copies.
- **Smaller fixes.** The Project Assistant offers only what would happen now; switching back to a
  short chat keeps following instead of showing Jump to Latest. A session whose folder is gone opens in the home folder instead of failing;
  stuck memory recovers on its own; the Focus button lines up with the composer; the README is a
  new front door.

Going back to `v0.7.0` (`SOVA_REF=v0.7.0`) hasn't been tested on this release: team inbox items,
per-turn outcomes and the Project Overseer's settings history are new stored data that v0.7.0
doesn't read.

## v0.7.0 — 2026-10-22

The Project Assistant grows up, owner requests get a home, and a focus view for reading a chat.
38 commits since v0.6.0. The highlights:

- **A real Project Assistant on the owner page.** It fills the phone with the composer pinned at
  the bottom, takes photos (when photos are on and the reply model sees images), draws, and can
  start a version for the owner to try when you allow it; with that off, it files a request
  instead. A started version shows Starting… until it answers.
- **"What it can do for you".** The owner page has Home, Assistant and Requests tabs, and a card
  that says what the assistant can do from the switches you set, with tappable suggestions.
- **Owner requests on the org page.** A Requests tab lists what owners asked for (Open, Done,
  Declined), and Start Chat opens a chat in the request's project with the request as a note.
- **Public links, share protocol 2.** Your computer decides which pages of its links open, so new
  pages need no gateway update. **If you run a gateway, update it once:** Settings → Public links
  warns when it is behind and offers Resync.
- **Focus view.** A corner button in a chat hides everything but its title and the conversation;
  your draft is kept, and the choice stays across chats and reloads.
- **The Overseer can round up the work**: what is still open in each session over a window, and a
  search of what sessions said.
- **Smaller fixes.** The Timeline names who sent a message, and Inputs Only counts what you typed;
  the sidebar keeps its scroll position through refreshes and a collapse sticks; a chat that
  finished starting early says it is ready at once; the mode menu says when someone other than you
  turned a mode's hooks on.

Going back to `v0.6.0` (`SOVA_REF=v0.6.0`) hasn't been tested on this release: the owner page's
tabs, requests and assistant versions are gone there, and a gateway already updated to share
protocol 2 hasn't been tried with it.

## v0.6.0 — 2026-10-19

Guided tours, everything as a command, and the Overseer's approvals in its head. 63 commits since
v0.5.0. The highlights:

- **Guided tours.** Ask a chat for a tour of a real feature: with vis on, it records checked
  step-by-step views at desktop and phone size, and you read it with Back and Next, share it by an
  expiring link that shows exactly the edition you reviewed, or attach it to a hand-off. A recording
  that needs a sign-in waits for you on the tour card and in Needs you.
- **Everything is a command.** Sova's actions are one catalogue: the command palette, the `sova`
  command line (`sova list`, `sova run`), extensions' own keys and places, and remote commands
  across the mesh all reach the same actions. A project mode can now ship **commands** you and
  scripts run by name, and **hooks** that run after a reply; only you approve a mode's hooks, never
  the Overseer.
- **Approvals & Schedules move to the Overseer's head.** They left the composer for a Schedules
  menu in the head (the first item of ⋯ on a narrower window), with a dot while a schedule waits for
  your approval.
- **Overseer card clicks never get lost.** A click that doesn't reach the Overseer brings its
  buttons back with "Your click didn't reach the Overseer. Click again." instead of becoming typed
  text, and an approved act runs before the card records its answer.
- **The Overseer can send an owner their page link** on WhatsApp, as your act only.
- **Steadier chat starts.** A failed start retries once quietly before it says "This chat didn't
  start.", and old failure banners leave once a newer turn starts.
- **Spec tools.** Agreed stamps say where the go-ahead was given, every area says what it doesn't
  own, merges of a spec go block by block, and the list of sections to read is shorter and ranked.

Going back to `v0.5.0` (`SOVA_REF=v0.5.0`) hasn't been tested on this release: a project mode that
declares commands or hooks shows as broken there, and the Overseer's approvals return to its
composer chip.

## v0.5.0 — 2026-10-19

Chat powers, a Folders sidebar and steadier chat starts. 53 commits since v0.4.0. The highlights:

- **Switches replace overseer levels.** A project overseer's powers are On/Off switches in two
  columns, what it may do on its own and what the client's Project Assistant may set off, instead
  of levels L0–L3. Your old level carries over (what it allowed is On, the rest Off). While a brake
  holds, every switch acts as Off and draws held; what you set is kept.
- **Every chat can read the project's spec.** Chats look up the product documentation on their own,
  and each conversation that gathers requirements writes its own spec draft, locked in only by an
  explicit yes.
- **The owner page gets the Project Assistant.** Versions to try behind the owner link, models per
  kind of work, outage alerts, and an owner link that turns off after 7 days unused.
- **Folders replaces Live & web.** The sidebar's top region is called Folders, sits under Projects
  and folds like it; a session a project already lists isn't repeated there.
- **Chats start more reliably.** A slow start names the step it is stuck in, a late hello no longer
  gives up early, and a reader who scrolls up while a chat streams stays where they are.
- **One update banner.** Every tab learns that Sova changed through the same banner, mesh on or off;
  the bottom-right "Sova was updated" note is gone.
- **Smaller fixes.** Less idle CPU, no Review Changes on a branch without commits of its own, and
  the changes viewer refuses an empty comparison instead of showing a different change.

Going back to `v0.4.0` (`SOVA_REF=v0.4.0`) hasn't been tested on this release: each project overseer
runs at a level Sova saved beside its switches, never looser than they were, so it may be allowed
less than here; the switches stay stored and return when you upgrade again.

## v0.4.0 — 2026-10-16

Memory for the Overseers, side-by-side steps drawings and a faster project page. 45 commits since
v0.3.3. The highlights:

- **Overseers remember.** The Overseer and project overseers run with memory on by default, and a
  project overseer has its own switch. Memory's view shows session ids whole, and the model is told
  to look a thing up in its memory before searching for it.
- **Steps drawings put paths side by side.** A steps drawing shows its paths in columns, with steps
  they share merged into one.
- **The project page opens at once.** It shows its sessions and the last cost count straight away
  and fills in branch details behind them. In the sidebar, each project folds on its own, New
  Session opens on its project, and Add Project is gone.
- **Messages sent while a chat starts arrive.** A message sent while its chat is waking, or left
  unsent when a page closes, is delivered by the server instead of being dropped.
- **Smaller fixes.** The Subagents row counts only live workers and names the ended ones in its
  tooltip; the changes viewer refuses a folder it can't open instead of showing nothing.
- **Docs.** Every Docs page was checked against the product documentation, and there are new
  Memory and Updates pages.

Going back to `v0.3.3` (`SOVA_REF=v0.3.3`) hasn't been tested on this release: overseers there run
with memory off, and a project overseer's own memory switch stays stored but unused.

## v0.3.3 — 2026-10-15

Updates from inside Sova, project modes, reply timings and a faster chat open. 198 commits since
v0.3.2. The highlights:

- **Sova updates itself.** Settings → General has an Updates section: it says what runs, checks
  Sova's repository daily (or now, with **Check Now**), and upgrades in a job of its own; a dot on
  Settings says when an update is waiting. Upgrade automatically never reinstalls a version that was
  put back.
- **Project minor modes.** A project can ship its own minor modes; they show in the chat's mode
  menu and turn on after you approve the mode's folder. Workers get their parent's project mode
  tools.
- **Reply timings.** A measured reply shows a timing card on its head, and the Agents page has a
  Performance tab.
- **Chats open at once.** A chat opens on its saved rows while it starts, and opening a sleeping
  chat (or selecting its workspace tab) starts it. A quiet chat closes after its idle time even with
  a tab open.
- **The changes viewer** shows each step's commits, keeps empty steps greyed with their reason, and
  orders commits by history.
- **Sidebar and Settings.** The sidebar's search is always on, the Overseer button lists project
  overseers with their unread replies, and multi-select and the Profiles section are gone. In
  Settings, **Cancel** discards unsaved edits and closes; Discard Changes is gone.
- **Resource monitor** says clearly how much memory Sova uses, and the server holds less of it.

Going back to `v0.3.2` (`SOVA_REF=v0.3.2`) hasn't been tested on this release: project mode
approvals, update settings and reply timings stay stored but unused.

## v0.3.2 — 2026-10-13

A macOS fix on top of v0.3.1.

- **Sova.app runs natively on Apple silicon.** macOS started the app, and the browser window it
  opens, under Rosetta: the first launch took about 25 seconds, macOS warned that the app "will not
  open in a future release of macOS", and the window was slower. Both now run natively. Re-run the
  install command to get the fixed app entry. Intel Macs are not supported.

Going back to `v0.3.1` (`SOVA_REF=v0.3.1`) changes no stored settings or sessions.

## v0.3.1 — 2026-10-13

A fix on top of v0.3.0.

- **Delegate finds Claude Code workers again.** Since v0.3.0 the Delegate mode reported every
  Claude Code profile as having no available worker, because it looked for Claude Code where it no
  longer registers. It now reads the same Claude model list the model picker uses, so the Planning,
  Investigation and Implementation profiles start their Claude Code workers as before.

Going back to `v0.3.0` (`SOVA_REF=v0.3.0`) changes no stored settings or sessions.

## v0.3.0 — 2026-10-13

Every chat now runs in a process of its own. 353 commits since v0.2.0. The highlights:

- **A server restart cuts nothing off.** Each chat, worker, team member and hidden chat keeps
  running through a restart or an update of the server, a reply in flight included; open browsers
  reconnect by themselves. A server-hosted tool that was running when the server stopped reports
  "outcome unknown" to its chat and is never retried.
- **New code reaches a chat at its next quiet moment.** A chat keeps the code it started with and
  shows **On older code** until it reloads on its own, or until you press **Reload Now**.
- **Chats outlive the server.** With no server, a chat exits by itself once it has been idle for
  its idle time; `bun scripts/stop-chats.ts` stops every recorded chat at once.
- **A chat cut off mid-reply picks up again.** A chat whose process died mid-run is resumed once
  by the next server, even across a restart, and never twice.
- **Steadier workers.** A worker start interrupted by a restart is finished when its parent asks
  again, and a finished worker's wake reaches its parent even when the first try fails.

### What you must do differently

- **Chats need Bun.** A server started on Node (`sova --node`) runs no chats or workers: opening
  one is refused. The default `sova` runs on Bun.
- After updating, open chats show **On older code** until they reload; nothing is lost.

To go back, install `v0.2.0` with `SOVA_REF=v0.2.0`, after stopping every chat
(`bun scripts/stop-chats.ts`); going back hasn't been tested on this release.

## v0.2.0 — 2026-10-13

The first stable release. The install command now installs the newest release instead of
`master`:

```sh
curl -fsSL https://raw.githubusercontent.com/Naomarik/sova/stable/scripts/install.sh | bash
```

Re-running it updates to the newest stable release; an install of `v0.1.0` moves to `v0.2.0` the
next time it runs this command. About 3,400 commits since v0.1.0 (2026-09-22). The highlights:

### Install and run

- **Runs on Bun.** The server runs on the Bun version Sova is tested on, which the installer
  downloads into the install directory and checks against a recorded checksum. `sova --node` runs
  it on Node instead.
- **Sova in your app launcher.** The installer adds a **Sova** entry that opens the app already
  signed in, in a window of its own (`sova open` does the same from a terminal), and offers a login
  service on macOS (launchd) and Linux (systemd).
- **One access token per install.** Every browser signs in once; `sova open` passes the token for
  you, and a phone pairs with a one-use QR code.

### Working with agents

- **Memory**, a minor mode that lets a long chat outgrow its context: a cheap model folds older
  messages into summaries the model can open back up, and the transcript you read never changes.
- **Settings → Alignment**: align's writing style, its Visuals, and an adversarial review that has
  a fresh, read-only reviewer check the plan and the diff of risky work.
- **Subagent profiles** keep Delegate's routes under one name; workers come back as idle entries
  after a server restart.
- **Worktrees and the changes viewer**: a session tracks the git worktrees it works in, and what it
  changed reads as numbered steps, each with the agent's why.
- **The Overseer**, a session that reads all the others: it says what needs you, starts and prompts
  sessions, and confirms first when a request is risky.
- **Claude Code models** in chat and in workers, across several Claude logins with failover on a
  usage limit (logins read from the macOS keychain too).
- **A sandbox per session**, playbooks and schedules, and inline diagrams and charts (vis).

### Away from the desk

- **Your phone**: add Sova to the Home Screen, pair once, and get a push notification when a
  session needs you.
- **Share links**: read-only links to a session or part of it, as a snapshot or live, on an address
  you set up.
- **Mesh (preview)**: list and drive the sessions of every Sova host on your tailnet from one page.
- **Organizations (preview)**: hand one conversation from person to person, each through their own
  link, and keep every decision.

### Also

- A usage page, a resource monitor that charges load to the session that caused it, model rules,
  and local voice input.
- A website with docs for every mode and feature.

If you go back to v0.1.0 (`SOVA_REF=v0.1.0`), settings and sessions this release wrote may not read
the same there.
