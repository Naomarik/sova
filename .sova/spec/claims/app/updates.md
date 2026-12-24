# §app/updates — Updates

Sova keeps itself current from its own repository, `github.com/Naomarik/sova`, and from no other.
The **Updates · this machine** section at the bottom of Settings → General
(§app.settings-dialog/general) says what this server runs, checks the chosen source for something
newer, and upgrades this machine's copy when the operator says so, or by itself when Upgrade
automatically is on. The **Server · this machine** block above it says when this server started
and restarts it, from there or from Sova's command line (§app.updates/restart). An upgrade never
moves to older code on its own (going back, to a release you chose or from a withdrawn release, is the
operator's button only, on an installed copy), never touches a copy it can't move
safely, and keeps the version that runs now until the new one answers. The server owns all of it:
checks run whether or not a browser is open, and the state lives in `<stateRoot>/updates.json`.

## §app.updates/running — What runs, and what kind of copy it is

A line at the foot of the section's panel names what this server runs: the release when its commit is a release
tag (`Sova v0.3.2 · stable release` on an installed copy, `Sova v0.3.2 · release` on any other),
otherwise the branch (or `detached`) and how far past the newest release it is
(`master · 86 changes past v0.3.2`), with the commit's short id in mono and a chip naming the kind
of copy (**Installed copy**, **Developer copy**, **Check only**). It
is read from the server's own checkout with git (`git describe --tags --match 'v[0-9]*'`, the
moving `stable` tag excluded), never from `package.json`. A server that runs from no git checkout
says so and offers neither a check nor an upgrade.

The second fact is the kind of copy, which decides what an upgrade may do:

- **Installed copy** — the checkout `scripts/install.sh` made: a `sova` launcher it wrote
  (`# sova-launcher v1`) points at this checkout, and the checkout holds its own Bun
  (`.bun/bin/bun`). Its server runs as the installer's login service (`sova.service` on Linux, the
  launchd agent `io.github.naomarik.sova` on macOS, each carrying `sova-service v1`) or, with no
  service, as a process the launcher started.
- **Developer copy** — any other git checkout (not a linked worktree) whose server is the main
  process of a user service: a systemd user unit (such as an adopted `sova-runtime.service`,
  §app.project-services/adopt) or a launchd agent. It can hold a chosen release and move forward to
  it (§app.updates/source), never back: Go Back is not offered there, and where it would be a line
  says "This is a developer copy, so it goes back with git, not from here."
- **Check only** — anything else: a linked worktree, a hermetic dev server, a checkout started in a
  terminal. The section checks and shows what it finds, and offers no upgrade (Upgrade
  automatically is disabled there); a line says why ("This copy runs from a worktree, so it updates
  with git, not from here."). It never moves, a chosen release included: where a move to or back
  to it would be offered, a line says "This copy only checks, so it doesn't move to another release
  from here." A check from a worktree fetches into the repository it shares with its
  main checkout, still only under `refs/sova-updates/*`.

## §app.updates/source — Where updates come from

**Update from** chooses the source, always a ref of Sova's own repository:

- **Stable releases** (the default): the moving `stable` tag, named by the numbered release it
  points at (`v0.3.3`).
- **Latest changes (master)**: the `master` branch.
- **A branch**: a branch named in a text field. Save Changes asks the repository whether the
  branch exists (`git ls-remote`) and refuses a name it doesn't have ("Updates: Sova's repository
  has no branch `feat/x`.") or that isn't a valid branch name; nothing is written then. The form
  checks the name first, by the server's own rule: while the field is blank ("Name the branch.")
  or holds a name git wouldn't take as a branch ("{name} isn't a branch name git takes."), it is
  red with that line under its hint, which stays, and Save waits, the footer saying "Updates: " and
  the same words. The form and the server's save read one rule (`shared/branch-name.ts`).
- **A specific release**: one numbered release, picked from a **Release** dropdown that appears under
  it, as the branch field does under A branch. Picking this source lists the releases at once when
  none are listed yet (it reaches Sova's repository) and starts on the release that runs, when that one can be chosen; every
  check that reaches the repository lists them again. The list holds the 10 newest releases this
  copy can install, newest first, each with its date, as "v0.19.0 · Oct 14 · newest": it marks the
  newest release that isn't withdrawn ("newest"), the one this copy runs ("runs now") and any taken
  back ("withdrawn", §app.release/withdraw), which is shown but can't be chosen. The release you hold
  stays in the list even once 10 newer ones push it out, and the box always names the release the
  form holds. Its hint says "The 10 newest releases this copy can install. Saving holds the one you
  choose; it installs nothing.", followed by why going back isn't offered on a copy that can't
  (§app.updates/running); while listing, "Listing the releases this copy can install…"; when none
  fits, "No release this copy can install was found."; when listing fails, "Couldn't list the
  releases: …", which goes once a list arrives; picking the source again asks again. A release this copy can install is one whose own installer takes every option this
  copy's upgrade passes it (its service, port, launcher and app-entry choices) and keeps the replaced
  install (§app.updates/upgrade); older ones aren't listed. Until a release is chosen, Save waits,
  the footer saying "Updates: Choose a release." Save Changes lists the releases again and
  refuses, writing nothing, a release that isn't among those this copy can install ("Updates: v0.9.0
  isn't a release this copy can install. Choose one from the list."), one withdrawn ("Updates:
  v0.18.1 was withdrawn: {why}. Choose another release."), or any release when the list can't be read
  ("Updates: Couldn't list Sova's releases to look for v0.18.2: …"). Saving a release holds it:
  Upgrade automatically is saved off (§app.updates/auto-upgrade), and Sova moves to the release only
  when you press the button (§app.updates/held-release).

The repository is never a setting: no field names another, and a fork is never followed. The
test-only environment variable `SOVA_UPDATES_REPO_URL` points a server at a stand-in repository;
the section never shows or sets it.

Changing the source installs nothing. It is saved with the dialog's Save Changes, like every
server-backed form (§app.settings-dialog/save-bar), and the next check (or Check Now) compares
against it; the upgrade button then names the act: `Upgrade to v0.3.3` for a release,
`Upgrade to Latest master` when the copy already runs that branch, `Switch to feat/x` when it runs
another, and for a held release `Upgrade to v0.18.2` when it is newer than what runs, `Go Back to v0.18.2`
when it is older, or `Move to v0.19.0` off a held release that was withdrawn.

## §app.updates/check — Checking, once a day or now

**Check for updates automatically** is a checkbox, **on by default**. While it is on, the server
checks once a day, whether or not any browser is open. When the last check ran is kept in
`updates.json`, so a restart doesn't check early: a server that starts within a day of the last
check waits for the rest of the day. A check that couldn't reach the repository tries again an hour
later. **Check Now** checks at once, whatever the checkbox says.

A check reads the repository's refs with `git ls-remote` (no GitHub API), the numbered releases'
withdrawn markers (`refs/tags/withdrawn/*`, §app.release/withdraw) among them, and fetches the
source's commit and those markers into a private ref namespace of the checkout (`refs/sova-updates/*`), touching no branch,
no tag, no `HEAD` and no working file. In a shallow clone (the installer's) the first check fetches
the history it needs to compare. It finds one of:

- **Up to date** — the source is at the commit that runs.
- **Update available** — the source is newer: "Update available: v0.3.3", whose notes open from
  **Release Notes** in the reading window (§app.updates/release-notes): every release between
  the one that runs and the one offered, in full, never shown as a fold in the section; or for a
  branch "12 new commits · latest: <subject>" with **See the Changes**, the comparison on GitHub.
- **Ahead** — the commit that runs is newer than the source: "You're ahead of Stable; updates
  resume when Stable catches up." No button. Sova never moves to older code on its own: it moves to
  an older release only when you chose that release (§app.updates/source) and pressed Go Back, and
  only on an installed copy. Otherwise a newer numbered release is the only way forward from a
  release, and the source must contain the running commit.
- **A held release** — with A specific release as the source, the check says where this copy
  stands against the release you hold, and what happens when that release is withdrawn
  (§app.updates/held-release).
- **Withdrawn** — for Stable, the release that runs carries a withdrawn marker: a warning says
  "{tag} was withdrawn: {why}." and "This copy runs a release that was taken back {when}. Nothing
  changes on its own; Go Back to {previous} moves it to the release before.", the result line says
  "Stable is back on {previous}.", never "ahead", and an installed copy is offered **Go Back to
  {previous}** (the upgrade's own confirm and job). A developer copy is told the same and offered
  nothing: it is never moved back.
- **Diverged** — neither contains the other (the branch was rewritten, or the copy runs a branch
  the source never had). An installed copy offers to install the source as it is now, saying it was
  rewritten; a developer copy refuses ("Your copy's branch isn't part of master's history, so we
  won't move it."). For Stable, a diverged copy whose newest release is the source's release or a later one is
  ahead, never offered the older one.
- **Another branch** — a developer copy follows a source only from the branch that source names:
  master for Latest changes, the named branch for a branch source, and master or a detached HEAD
  for Stable or a held release ("You're on topic; switch to master or a release to follow v0.18.2.").
  On any other branch the check offers nothing and says why ("You're on topic; switch to
  master to follow it."); nothing of the developer's is moved to follow a source it isn't on.

A check that fails says what failed and when ("Couldn't reach Sova's repository: …"), and leaves
everything as it was. The section shows when the last check ran and what it found; a check made
against another source, or before the running commit changed, reads "Not checked against Stable
yet." until the next one.

`SOVA_UPDATES_CHECK=off` stops every check (the daily one and Check Now); the section says checks
are off on this server. Unset, a test process (`NODE_ENV=test`, or `node --test`) never checks, and
`pnpm run dev:hermetic` sets it off unless you set it yourself.

## §app.updates/held-release — Checking a release you hold

With A specific release as the source (§app.updates/source), the check says where this copy
stands against the release you hold. On it: "You're on v0.18.2, the release you chose.", no
button; while a release newer than it (and not withdrawn) exists, that line is instead "Holding
v0.18.2. v0.19.0 is the newest release.", and nothing else announces it: no dot on Settings
(§app.updates/indicator) and no offer to install it. Behind it (the copy runs an older release, or
a commit the release contains): "You chose v0.18.2, which is newer than this copy." with
`Upgrade to v0.18.2`, on an installed or a developer copy. Ahead of it (a later release, or
changes past it): "You chose v0.18.2, which is older than this copy."; an installed copy is offered
`Go Back to v0.18.2` (§app.updates/upgrade); a developer copy is offered nothing and told "This is
a developer copy, so it goes back with git, not from here."; a check-only copy is told it only
checks (§app.updates/running). Neither offer brings the Settings dot.

**Withdrawn later.** When the release you hold is withdrawn later (§app.release/withdraw), a warning says "{tag} was withdrawn: {why}." and "You chose to hold this
release. It was taken back {when}. Nothing changes on its own", and Settings carries its dot
(§app.updates/indicator). Only a move forward is offered: when the newest release that isn't
withdrawn (and that this copy can install) is newer than what runs, the warning adds "; Move to
v0.19.0 installs that release and holds it instead." and the button `Move to v0.19.0` does that,
with the upgrade's own confirm. Update from moves its hold to v0.19.0 only once that job succeeds,
and only if you haven't chosen anything else meanwhile (a choice made while the job runs stands).
If the job is put back or fails, the hold stays on the withdrawn release, and the next check again
says it was withdrawn, with the dot. When this copy already runs that release, the line says "You run v0.19.0, the newest release; choose it under Update from
to hold it."; when it is older, "v0.18.0 is the newest release that isn't; choose it under Update
from to go back to it.", and going back to it is chosen under Update from, behind going back's own
confirm; with none, "Choose another release under Update from." Nothing moves on its own.

## §app.updates/release-notes — Release Notes, in the reading window

**Release Notes** stands beside **Check Now** whenever this copy has notes to show: its checkout
holds a `CHANGELOG.md` with at least one release in it. A server that runs from no git checkout, or
whose changelog is missing, shows no button. Pressing it reads the notes afresh, from the changelog
shipped in this copy and, when a check found a newer release, the changelog of that release, and
opens them in the reading window (§app/markdown-viewer), titled "Release Notes", formatted, newest
first. The changelog's opening words before its first release are left out. Closing the window
returns focus to the button.

The window holds, in order:

- **What's new, when a newer release is on offer** (Stable, with a numbered release): under a
  divider "New in v0.3.4 — not installed yet", the notes of every release after the one that runs,
  up to and including the one offered, newest first and uncut however many there are, ending with a
  link to the offered release's notes on GitHub. Nothing is new when the offer is a branch's
  commits, or Go Back to an older release (§app.updates/check).
- **What you'd leave, before going back**: while going back to the release you hold is on offer
  (an installed copy, §app.updates/held-release), first a divider "Going back to v0.18.2 leaves v0.19.0,
  v0.18.3", then the notes of every release you'd leave, newest first and uncut, then a divider
  "v0.18.2, where you go back to" over that release's notes and every earlier one's. The Go Back
  confirm's Read Their Notes opens this (§app.updates/upgrade).
- **Past its release:** on a copy that runs changes past its newest release, one line: "This copy
  is 86 changes past v0.3.2. Those changes have no release notes yet." No list of those changes and
  no comparison link.
- **What runs:** a divider "You're on v0.3.2" marking the release this copy runs (or last
  released from), followed by that release's notes and every earlier release's.

The notes are read-only: reading them checks nothing, fetches nothing and changes nothing. Who may
read them follows `GET /api/updates` (§app.updates/operator): readable like any gated route, and a
mesh peer needs the `full` grant.

## §app.updates/indicator — A dot on Settings

While the last check found an update this copy can install, the Settings gear at the foot of the
sidebar (and the spine's Settings button) carries a small accent dot at its top right, and its
label says "Settings · update available". Inside Settings the same dot leads you to the part to
look at: the General tab carries it at the end of its row, and its name reads "General · update
available"; the "Updates · this machine" heading in General carries it after its words. The gear,
the tab and the heading show and clear together, from one answer: there is no "seen" state, and
Settings still opens where it did. Should more than one reason ever need a look, the gear's label
names each reason once. Nothing else announces it: no popup, no toast.

While you hold a release (§app.updates/source), the dot shows only when the release you hold was
withdrawn (§app.updates/held-release), on a copy that can upgrade. A newer release, the move forward to the
held release and going back to it bring no dot: the section's own line is all.

## §app.updates/upgrade — Upgrading, keeping the version that runs

An update this copy can install has one button that names it. Pressing it asks once, inline:
"Sova restarts once v0.3.3 is built. Chats keep running and move to the new code when they're
idle." with **Upgrade Now** and **Cancel**. Confirmed, the upgrade runs as a job of its own,
outside the server's service, so the restart it causes can't cut it off: a transient systemd user
unit (`systemd-run --user`) where there is a user manager, else a process detached in a session of
its own (macOS). The job writes its progress, its result and a log under
`<stateRoot>/updates/jobs/<id>/`, and the section shows the steps as it goes — Downloading,
Installing, Building, Restarting, Checking — and, after the restart, the outcome.

The version that runs keeps running until the new one is built. Then the server restarts, and the
job waits up to 60 seconds for `GET /api/health` to report the new commit. Only then is the
previous version deleted. If the new version doesn't answer in time, the job puts the previous one
back, restarts it, and says so ("v0.3.3 didn't start within a minute, so we put v0.3.2 back.").
A failure before the restart changes nothing: the section names the step that failed, says once
that nothing changed, and gives the log.
Sessions, settings and chats are never touched by an upgrade.

**Going back.** Go Back to the release you hold, when it is older than what runs (§app.updates/held-release),
is offered only on an installed copy, its button outlined in red, and runs the same job, with the same keep-previous, 60-second
check and put-back; the steps read "Going back to v0.18.2". (Go Back from a withdrawn release under
Stable keeps the upgrade's own confirm.) Its inline confirm says more than an upgrade's: "Going back
to v0.18.2 leaves 2 releases: v0.19.0 and v0.18.3. Settings saved by them may not be read by
v0.18.2, and may be dropped." (with nothing left behind, only the second sentence), then "We save a
copy of your settings files first; chats aren't copied or changed. Sova restarts once v0.18.2 is
built, and if it doesn't start within a minute we put v0.19.0 back. Upgrade automatically is switched
off." When the release you go back to predates holding a release, it adds "v0.17.0 doesn't know about
holding a release: once there, Update from shows Stable releases and offers updates again. Keeping
Upgrade automatically off is what holds you there." Its buttons are **Go Back Now**, **Read Their
Notes** (the Release Notes window with the notes you'd leave first, §app.updates/release-notes, shown
when this copy has notes) and **Cancel**. Confirmed, Sova first copies the settings files at the top
of its state folder (files only, never a folder, so no chat; logs and temp files left out) into
`<stateRoot>/updates/before-<id>/`, then saves Upgrade automatically off, and only then starts the
job. A copy that fails starts nothing ("Couldn't copy your settings before going back, so we didn't
start: …"). The result says where the copy is ("Went back to v0.18.2. Your settings from before going
back are in …"), and for a day the section shows "Went back to v0.18.2 2h ago." with "Your settings
from before going back are saved in …". Putting the copy back is by hand. The server takes going back
only on an installed copy, only from this confirm, never automatically: anything else is refused and
nothing starts.

**Refused before it starts.** An upgrade, move or Go Back to a release whose own installer can't
keep the replaced install, or doesn't take every option this copy's upgrade passes it, is refused
before anything runs, and nothing changes: "v0.9.0's installer doesn't take --no-app-entry, which
this copy's upgrade passes, so we won't start it." It never starts and then fails.

- **Installed copy**: the job runs the target's own `scripts/install.sh` (taken from the target
  commit) on this checkout, with this install's launcher directory and port, non-interactively,
  asking it to keep the replaced install (`SOVA_KEEP_PREVIOUS`, §app/installer). The
  installer's service restarts as it always does; with no service, the job stops the old server and
  starts the launcher again, on the same port and the same `HOST`.
- **Developer copy**: only by fast-forward, only from a clean tree, and only on the branch the source
  names (master, the named branch, or for Stable master or a detached HEAD, as for a held release): the button, Upgrade
  automatically and the job itself each refuse another branch, changing nothing. The job refuses, changing
  nothing, when tracked files have uncommitted changes ("Your copy has uncommitted changes in 3
  files. Commit or stash them, then upgrade.") or when the move isn't a fast-forward. On a branch it
  moves with `git merge --ff-only`; a detached checkout is moved to the new commit only when it
  contains the old one. It then installs dependencies (`pnpm install --frozen-lockfile`), builds into
  a staging directory, swaps the build into `dist/` and `dist-share/`, and restarts the unit. A
  rollback moves the branch back to the commit it was at, reinstalls and puts the previous build
  back. Local branches, other worktrees, stashes and untracked files are never touched. It runs no
  installer, so the launcher and the app entry stay as they are (§app.installer/mac-app).

Only one upgrade runs at a time, and Check Now waits while it does. No upgrade starts while a
restart is scheduled (§app.updates/restart). A successful upgrade then
shows one quiet line in the section's ordinary grey status text, like "Checked 2h ago.":
"Upgraded to v0.3.3 2h ago.", for a day, with no box, no colour and no log path. A failed upgrade,
or one that was put back, keeps its box (red, or amber when put back) with the path of its log, for
a day. Every outcome is kept in `updates.json` (`lastUpgrade`: from, to, when, outcome, log).

## §app.updates/auto-upgrade — Upgrade automatically

**Upgrade automatically** is a checkbox, **off by default**. On, a check that finds an update this
copy can install starts the same upgrade the button would, with the same refusals, keep-previous and
rollback; nothing is asked. A refusal (uncommitted changes, not a fast-forward, another branch) is shown in the
section and tried again only at the next check. Going back, to a chosen release or from a withdrawn release, is never automatic: Upgrade automatically never
takes Go Back. While a release is held (§app.updates/source), Upgrade automatically is off: saving
the hold saves it off, the switch shows off and disabled with "Off while you hold a release." under
it, and nothing installs on its own, neither the held release nor a newer one. Leaving the hold
leaves it off until you turn it on again, and going back switches it off before the job starts
(§app.updates/upgrade). A version that was put back because it didn't start
within a minute is never installed again automatically ("v0.3.3 was put back last time, so it isn't
installed again automatically. Upgrade by hand to try it again."); the button
still offers it. An upgrade that failed and changed nothing (a network error) is tried again at the
next check.

## §app.updates/restart — Restart Sova

The **Server · this machine** block of Settings → General, just above Updates · this machine,
says when this server started ("Started 2h ago") and the branch and short commit it started on,
in mono (`master · abc1234`), and offers **Restart Sova**. What it shows comes with
`GET /api/updates` (in `running`: `startedAt`, `canRestart`, `restartWhyNot`, `restartUnit`,
`diskAhead`), readable like the rest of it.

- **Which copy can.** Only a copy whose server is the main process of the service that runs it
  restarts itself: an **Installed copy** run by the installer's login service, or a **Developer
  copy** (§app.updates/running). Every other copy (a hermetic or terminal-started server, an
  installed copy the launcher started with no service, any linked worktree, even one Sova's
  project tools run as a unit) shows the block with no button and says "This copy isn't run by a
  service, so it can't restart itself. Restart it where you started it."
- **Asking.** Pressing Restart Sova asks once, inline: "Sova restarts in a few seconds. Chats
  keep running; open tabs reconnect." with **Restart Now** and **Cancel**. When the code on disk is
  newer than what runs, the confirm adds a line naming only what applies: "It loads newer code: 3
  new commits and uncommitted changes since it started." ("1 new commit", or "uncommitted
  changes" alone). Commits are those on the checkout's `HEAD` since the commit the server started
  on; uncommitted changes count only when the tree's build id (the one a chat's `On older code`
  reads, §app.chat-processes/code-pickup) differs from the one the server started with, so changes
  it already started with don't. Cancel closes the question and restarts nothing.
- **One start time.** This server's start is one value, when its process started: `GET /api/health`'s
  `startedAt`, `running.startedAt` in `GET /api/updates`, and the restart's reply all give the same
  one, so the old process never answers as a new start.
- **The restart.** Confirmed, the block first reads the start to wait past from `GET /api/health`,
  falling back to the start it already shows; with neither, it restarts nothing and says "Couldn't
  restart Sova: it didn't say when it started, so we couldn't tell when it's back. Nothing was
  restarted." Then `POST /api/updates/restart` schedules the restart of the service
  that runs this server the way an adopted unit's `apply` does (§app.project-services/adopt) and
  answers 202 first (`scheduled`, the current `startedAt`, `inSeconds`); the service restarts 3
  seconds later (`systemd-run --user --on-active=3s` running `systemctl --user restart <unit>`; on
  macOS a process in a session of its own that runs `launchctl kickstart -k` on the agent).
  Nothing builds, nothing is checked for busy sessions and nothing is held: chats, workers and
  replies keep running in their own processes (§app.chat-processes/survives-restart), and each
  moves to the new code at its next quiet moment (§app.chat-processes/code-pickup).
- **While it restarts.** The button reads "Restarting…" and is disabled, and a polite live region
  says "Sova is restarting. Waiting for it to answer…". The page asks `GET /api/health` every
  second until it answers with a start other than the one it read before asking; then the same region says "Restarted just now.
  Runs master · abc1234." and the started line shows the new start. Nothing else announces it: no
  toast elsewhere.
- **When it doesn't come back.** After a minute with no new start, a warning says "Sova hasn't
  come back after a minute." and "Check its service from a terminal:
  `systemctl --user status <unit>`." (on macOS `launchctl print gui/$(id -u)/<label>`) "We keep
  asking, and say so here when it answers." It then asks every 5 seconds; when Sova answers, the
  warning goes and the block says Restarted.
- **When it can't start.** A restart that is refused, or that can't be scheduled (`systemd-run` or
  the macOS process fails: 500 with its reason), shows an error, "Couldn't restart Sova: <reason>.
  Nothing was restarted.", and the button is back as it was.
- **One at a time, never with an upgrade.** While an upgrade runs, the button is disabled and the
  block says "An upgrade is running; it restarts Sova itself."; the server refuses a restart then
  (409, the same words). While a restart is scheduled, another is refused (409, "Sova is already
  restarting."), and so is an upgrade, Upgrade automatically's included (409, "Sova is
  restarting. Upgrade once it's back."). A scheduled restart that hasn't stopped this server
  within 2 minutes didn't happen: both refusals clear and the button is back.

**Who may.** `POST /api/updates/restart` answers only your own page on this machine
(§app.access/your-click). The catalogue lists it as `server.restart` (§app/settings-commands), so the
command exists, and it answers anything but the page with 403 ("Only the user restarts Sova. Ask them to
press Restart Sova in Settings → General. Nothing was restarted."): a script, a chat's terminal, a call from
the peer listener, a call with no socket (the Overseer's in-process dispatch, a schedule), the Overseer's
sender header and an extension's backend. No agent tool offers it. The one chat that restarts Sova,
its own merge thread after a landing (§chat.merge-queue/sova-restart), does it through the merge
verb `merge.restart`, which Sova runs and which restarts the unit as Apply does; this request
refuses it too. Every restart asked for is recorded with its origin: the server's
log names who asked (`browser`, `command server.restart (<caller>)` or `script (<caller>)`, the
caller as §app.command-audit/attribution names it), the unit, and whether it was scheduled or
refused; a script's call also leaves its row in Sova's record of who ran what
(§app.command-audit/record).

## §app.updates/operator — Only the operator

Only the operator, at a signed-in browser, can check, list the releases to hold, change the update
settings or upgrade: `POST /api/updates/check`, `POST /api/updates/releases`, `PUT
/api/updates/settings` and `POST /api/updates/apply` answer only your own
page on this machine (§app.access/your-click). Anything else is refused with 403 ("Only the user updates
Sova. Ask them to do it in Settings → General. Nothing was changed."). No agent tool
reaches them, none of them is on the command catalogue, and a mesh peer needs the `full` grant even to read them (§mesh.peers/grants). `GET /api/updates` (what runs, what the last check found, the job's progress) is
readable like any gated route. The daily check and Upgrade automatically are the server's own.

## §app.updates/reload-note — "A newer Sova is available"

Every Sova page learns that Sova changed under it in one way, with or without the mesh: the
stale-tab banner across the top of the page (§mesh.front-door/stale-tab). The page asks
`GET /api/mesh/hello` once at load and keeps the build it reports (a fingerprint of the page the
server serves) as its baseline, then asks again on every socket reconnect and whenever the tab comes
back into view. When the build differs from the baseline, as after an upgrade or a rebuild of the
page, the banner shows. A server that restarts on other server code but serves the same page shows
nothing, and a server that reports no build (a dev server behind Vite) never shows it.

The banner says "A newer Sova is available." and "Reload when you're ready.", the same words with
the mesh on or off, with **Reload Tab**, which reloads the page, and **Dismiss**, which hides it
until the next change. A different wire protocol
shows the banner's warning instead, with Reload Tab and no Dismiss. There is no other notice: no
note in a corner of the page. A card that can't load its code because Sova changed under the page
also points to the update: its box asks for a page reload (§chat.transcript-cards/toolkit), and the
page checks for the banner at that moment too. Chats move to the new code when they're idle, as
after any restart (§app/chat-processes).

Sova keeps no previous build's files. A request for an app code file under `/assets/` that this
build doesn't have is answered "not found", never with the app's page in its place, on the main
listener and the share listener alike (§app.baton/share-listener); every other app page address
still opens the app.
