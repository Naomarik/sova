# §app/project-runtime — The project's software registry

> Part of the Sova design spec · [overview](../design/overview.md)

Every registered project, standalone or placed in an organization, has a **software registry** on
the host that runs it: what its main checkout declares in `.sova/project.json`
(§app.project-services/contract), whether conformance proved it, and whether the project's stack moved since. It is kept in a
host-local statechart, `runtime/<p>`, beside the project's watch. It is filled by the **Project
verbs** playbook, which a coding session runs on a branch of the project, and it is read by the
project page's Running Copies tab (its setup line and Recent list) and by the overseer. What runs right now (units, pids, instances) is
never stored in it: the engine's status is the truth for that, joined in when the registry is read.

## §app.project-runtime/registry — What the registry holds

`runtime/<p>` is a project-layer statechart: it knows the project id and root, never an
organization. The project statechart spawns it at its birth, beside its watch, in either kind of
engine, and the host starts it for every existing project each time the project's engine opens.
Its history stays on this host, and after an attach to another host it starts fresh there: proof
doesn't travel.

It holds, all of it read from the main checkout's HEAD, never its working tree:

- **The definition**: absent, invalid (with the parser's error), or present with its hash
  (§app.project-services/conform) and the commit it was read at.
- **The software**: one row per declared service, in declaration order: name, kind (process,
  static or container), scope, ports, requires, and the isolation method with its reason.
- **The data**: one row per declared data resource, in declaration order: name, kind (dir or
  hook), and whether it is sensitive (`sensitive: true`: derived from production, so no copy of it
  is ever shared).
- **The sources**: the files the definition says it was written from (its `sources`), and one
  fingerprint over their content at HEAD.
- **Proof**: the last conformance on main for this hash: suite version, pass or the failing check,
  when, and the memory it measured (each service's and each instance's peak and
  steady resident memory, §app.project-services/conform).
- **Registered**: the hash, suite, fingerprint and commit it was registered at.
- **The playbook run**: the verb playbook it runs (its id, title and what it proposes,
  §app.project-runtime/verb-playbooks), the coding session, its branch, why it was started, who
  started it, while it waits the open questions it asks, and its result.

`GET /api/projects/:pid/runtime` answers this, plus each service's live state per instance from the
engine's status. A unit still running for a service that left the definition (status reports it
degraded, "no longer in the definition") is listed apart, as an orphan, with the copy it runs in.

## §app.project-runtime/standing — Unregistered, conforming, registered, stale, failed

The registry has one standing, derived by one rule from the facts above, never set by hand:

- **Unregistered**: main has no `.sova/project.json`.
- **Failed**: main's definition is invalid, or the conformance of its hash failed.
- **Conforming**: main's definition is valid and its hash has no pass for the current suite.
  Entering it runs the full conformance on main by itself, with no gesture.
- **Registered**: proven, and the sources' fingerprint is the one it was registered with.
- **Stale**: registered, and the sources' fingerprint changed since (a dependency manifest, a task
  file, a compose file the definition was written from changed on main). The registry names the
  changed paths. This is drift: a fact the host observes, never an act anyone takes.

A new definition on main (a new hash) or a new conformance suite is registered afresh: conformed,
then registered at the sources' fingerprint of that moment. A failed definition stays failed until
main's definition or the suite changes, or a newer conformance of its hash passes (the conform
verb's, or the Project verbs playbook's on its branch). A Project verbs run that ends with nothing
to change, or whose merged branch leaves main's definition hash as it was, takes the sources'
current fingerprint as the registered one, so a stale registry is current again.

The project's overseer is told when the software goes stale (once per drift) and when it fails (a
reason to look soon); a registration, a proposal and a run's end reach it as news it reads on its
next look, except the end of a run the overseer itself started, which it is told about.

The host re-reads these facts when the engine opens, after a conformance or any verb that changed
something, after a merge of a branch, when the project page reads the registry, and every 5
minutes; it tells the statechart only when they changed.

The registry keeps a feed, one line per move, read from the statechart's log and returned with
the registry (the Running Copies tab's **Recent** list shows it, §app.project-runtime/software-card). It says, as the standing moves: "The project declares no software yet
(.sova/project.json is missing on main)." / "Conformance is running on main." / "The project's
software is registered: {n} services, proven at {hash12}." / "The project's stack changed since its
software was registered ({paths}). Run the Project verbs playbook to bring it up to date." /
"Conformance failed on main at {check}: {detail}." / "The definition on main is invalid: {error}"

## §app.project-runtime/onboard — Starting the Project verbs playbook

`POST /api/projects/:pid/verbs/onboard {why?, model?, playbook?}` (the project act `verbs/onboard`; the
overseer's `sova_project_verbs` verb `onboard`) starts the Project verbs playbook as a coding
session of kind `onboard` in its own worktree and branch, the way a build starts
(§app.project-overseer/coding-worktrees), titled "Project verbs: {project}", whose first prompt is
the playbook's turn plus the why (§chat.playbooks/what-gets-sent). The playbook is Sova's own
`system-playbooks/project-verbs/`, found there and nowhere else: a playbook of yours or the
project's with the id `project-verbs` replaces nothing (§chat.playbooks/system-playbooks). Its model is the one asked for (with its thinking, medium unless
given). Otherwise it is chosen from the models this host offers (the model picker's list), never a
ref outside it: claude-code's current Opus in Sova's catalog (`claude-opus-5-6`,
§app.claude-code-provider/catalog) if listed, else openai-codex `gpt-6.3-astra`, else `gpt-6-astra`,
each at medium thinking. When the list has none of them, or can't be read, nothing starts: "No
model for the Project verbs playbook: this host offers none of Claude Code Opus 5.6, openai-codex
gpt-6.3-astra or gpt-6-astra. Pick a model to run it with." It counts like a coding session against the
project's limits, and the operator merges its branch; nothing else does.

**One standing chat.** Each project has at most one open chat per verb playbook, the Project verbs
chat for `project-verbs`, kept as the Setup chat is (§app.project-setup/chat): it remembers what it
learned across refinements, and it stays open after it proposes and after it ends with "No change".
The operator's Set Up with a Chat or Change Setup… (§app.project-runtime/software-card) starts it
when there is none and otherwise opens it, sending nothing; each message the operator types in it is
a refinement (§app.project-runtime/playbook). An overseer's start (`sova_project_verbs` `onboard`)
while the chat is open and idle is delivered to it as its next message, the playbook's turn plus the
why, and never archives it; while the chat is working, waits on the operator's answers or holds a
proposal not merged it is refused (below).

**One worktree and branch for its life.** The chat keeps the worktree and branch it started on and
reuses them for every proposal. After its branch merges (Merge Branch, or a Land through the merge
queue, §app.project-runtime/merge) it carries on in that same worktree and branch, merging the
project's target into it first, as the Setup chat does. Only when its worktree was removed or its
build retired can it not go on there: it is then no longer the project's Project verbs chat, and the
next press (or an overseer's start) starts a new chat on a new branch from the target's newest
commit, told the earlier chats' paths, as a Start Fresh carries them.

**Start Fresh…** in the chat's head (where the Overseer's Clear sits in its own,
§app.overseer/head-layout) replaces it, only on the operator's own press, after a confirm: with a
branch holding commits beyond the target, "This chat is archived and a new one starts now; what it
learned goes with it. Its proposal on {branch} stays open, and the new chat carries on in that
branch.", with none "This chat is archived and a new one starts now, on a new branch; what it
learned goes with it.", with **Cancel** and **Start Fresh**. Confirmed, the chat is archived, a new
one starts with the playbook's turn, told the earlier chats' paths, and opens, and the toast says
"Started a fresh Project verbs chat." It is an operator act of Sova's own page and a command of the
commands catalogue, never an overseer's or a chat's: neither Overseer's `sova_project_verbs` offers
it, and nothing else archives the chat for a start. While the chat's worktree has uncommitted edits
the press is refused instead of asking to confirm: "The Project verbs chat's worktree has edits not
committed: commit or discard them in that chat, then Start Fresh." While the chat is working it is
disabled, with "The Project verbs chat is working: wait for its turn to end (or stop it), then
Start Fresh." under it. A branch with commits beyond the project's target stays: the new chat carries on in
the same worktree, branch and proposal, and is told the old chat's path. One with none ends with
the old chat: Sova removes the empty worktree and branch and the new chat starts on a new branch.
Archiving the chat any other way does the same, and the next press starts a new chat (on the kept
branch and proposal, when there is one). No path leaves the operator to remove a worktree by hand.

It needs the power `onboard` when the overseer starts it on its own, and it is refused when the project is
archived ("{name} is archived. Unarchive it first."), when the project's folder is not on this host
("{name}'s folder is on {target}: the playbook runs only on a local folder." or "{name}'s folder
{root} is missing on this host."), for `project-verbs` only, when the folder can't hold a branch
("Running copies are set up on a branch: {name}'s folder isn't a Git repository.", "…: the
repository has no commits yet.", "…: its checkout is on a detached HEAD."; never a refusal of the
Setup chat, deploy or release), when the playbook is missing ("No playbook \"project-verbs\" is
listed for {name}."), for an overseer's start while the chat is working ("The Project verbs playbook
is already running: \"{title}\"."), read from the project's builds even when the run's region lost
it, or while it waits on the operator's answers to its alignment questions ("The Project verbs chat
waits on the user's answers in \"{title}\": a start reaches it once they are answered.", as
§app.project-runtime/verb-playbooks keeps those answers the operator's), or while its proposal
awaits the operator's review, proposed and not merged ("The Project verbs chat's proposal on
{branch} waits on the user's review: a start reaches it once it is merged."), so an overseer never
changes a proposal the operator hasn't reviewed, while the operator's own message in the chat
still can; and, for an unattended
overseer, while the software is registered and current ("The project's software is registered and
current: the playbook has nothing to do."). A chat that ended with no change, or whose branch was
merged, still open, refuses nothing: the button opens it, and an overseer's start is its next
message. The archived, host
and Git refusals are read for the setup line before any press (`can.onboardWhy`), from the same
rule as the start, so the line and a press say the same sentence.

`playbook` (optional, default `project-verbs`) names another verb playbook: one of Sova's own by its
id, from `system-playbooks/` only, else one the project's folder lists
(§app.project-runtime/verb-playbooks); the run's title is then "{its title}: {project}", and every
sentence below names it by its title. The session starts in this computer's default mode with align
on beside it (§app.project-overseer/coding-mode).

The run's region moves idle → running → proposed (its branch has commits and its turn ended) →
idle (merged, or its worktree removed); a run that ended with no commits returns to idle with the
result "no change". A turn that ends while the session has open alignment questions waiting on the
operator (§chat.alignment/session-mark) moves it to waiting instead, whatever its branch holds, and
the next turn (the operator's answer) moves it back to running. In the standing chat, a turn that
starts after the run ended (a refinement the operator typed, or an overseer's start delivered to
it) moves the region from idle back to running: after "No change", as that turn starts; after its
branch was merged, once the turn's new commits show, since a merged branch reads as merged before
it reads as working, so the region rejoins when the refinement's first commit is seen and goes to
proposed. The registry's feed (the Recent list's, §app.project-runtime/standing) says
"The Project verbs playbook was started{: why}.", "The Project verbs playbook could not start.",
"The Project verbs playbook finished with no change.", "The Project verbs playbook proposes a
definition on {branch}: read it, then merge it." ("… proposes a deploy recipe on {branch}: …" for a playbook
that proposes `deploy`, "… proposes a release setup on {branch}: …" for one that proposes `release`; sova_project's Software block says the same of the run), "The Project verbs playbook waits on your answers in
its session.", "The Project verbs playbook's branch was merged." and "The Project verbs playbook's worktree was removed."

## §app.project-runtime/playbook — The Project verbs playbook

`system-playbooks/project-verbs/` is one of Sova's own playbooks, never listed
(§chat.playbooks/system-playbooks). It works in a worktree on its own branch, which `verbs/onboard`
cuts for it. It reads the project at HEAD, never
the main checkout's uncommitted edits. Its driver `scripts/project-verbs.mjs` only reads
(`inspect`, `plan`, `check`, `ram`) and canonically formats the definition (`fmt`, 2-space JSON
in the contract's key order), exiting 0 when all is well, 1 when it found something to act on and
2 when it couldn't check; it never starts or stops anything. Run on a project, it:

1. Reads the state: the verbs' status and doctor, the definition at HEAD, the last conformance
   report, and why it was started; `plan` says whether anything points at a change (no valid
   definition, a source changed since the definition's last commit, a stack file the `sources`
   don't list, a source gone, a service with ports but no `about`, a checkout service that may serve
   a page, static or with HTTP readiness, while the definition names no entry point).
2. Inspects the repository: its tasks, scripts, dependency manifests, compose and Procfiles, port
   and URL literals, gitignored runtime folders, the tools on PATH and the ports in use.
3. Reconciles, never regenerates: it keeps every service, key and order the sources don't
   contradict, and changes only what changed.
4. Chooses each service's isolation (ports per slot, per-slot names on shared infrastructure, a
   per-instance process on data copied from main, or a container) and records the method and why in the definition, with the `sources` it read.
   It marks a data resource `sensitive: true` when its contents derive from production (a store
   whose database id or name says prod, a task that clones or downloads production, a restore from
   a production backup), and its report says which resources it marked and why. It lists in
   `share.endpoints` only the ports a stakeholder should open (the app's page, a public API), never
   a REPL, nREPL, shadow-cljs, debugger, metrics, database or admin port nor a shared service, and
   declares `share: {"allow": false}` when a resource is sensitive or nothing is for a stakeholder to
   see; its report says which. Finding the app's entry point is required, as the verbs are: for
   every project with a page (a web app, a static site) it sets `open` to the endpoint and path
   where a person opens the app (its home page, never an API or health route) and checks that the
   page there answers with HTML; it leaves `open` out only for a library or an API-only project, and
   its report says why. It declares a service's `onMerge: "reload"` only when the main
   checkout's running copy of it should follow main and loses nothing by reloading, never on a
   REPL, a long-running job or a datastore; its report's service line says "reloads on merge".
5. On its own branch only, writes `.sova/project.json`, the project's helper scripts under
   `.sova/bin/`, the probe hook, a test command with a green smoke selection, `about` lines, and
   the smallest app change that reads its ports and data from the environment with today's literal
   values kept as the defaults, so the main checkout runs exactly as before, and one sentence in
   the project's CLAUDE.md or AGENTS.md: "Ports above are the main checkout's; in a Sova worktree
   use the ports in Sova's instance note, and run tests with project_verbs test."
   When a data resource is sensitive, a copy holding it must send nothing outward: the playbook
   finds the app's outbound channels in config and code (push notifications, chat bots, SMS,
   email, webhooks, payment and other third-party calls) and adds one environment switch,
   `SOVA_SILENCE_OUTBOUND`, that makes every send return without sending whenever it is set to
   anything but `0` or empty; the definition sets it to `${slot}` in every service's `env`, so
   every copy is silenced while the main checkout (slot 0, or run outside Sova with it unset)
   sends exactly as before. It adds a test to the smoke selection that fails if the switch is missing in a
   copy (`SOVA_SLOT` other than 0) and that calls each send path with transports that throw if
   reached. It proposes the definition only after a conformance passed with
   that test; when it can't verify the silencing, it stops and says so. It never prints, copies or
   logs a channel's credentials (bot tokens, push keys, API keys), in reports, fixtures, tests or
   commit messages.
6. Formats and checks the definition (`fmt`, then `check`: Sova's own parser, plus a fixed port on
   a checkout service, a slot's port that something listens on or another Sova instance holds, a
   service without `isolation`, missing `sources`, or a data `from` outside the project), commits
   on its branch, and runs conformance on the branch, reads what
   failed and fixes it, at most 6 runs.
7. Reports the services and their isolation, the entry (`open`, or why there is none), the conformance result (runs used, suite,
   hash) with each service's and instance's measured memory, the test command and smoke counts,
   the app files it adapted, the outbound channels it silenced and how, the deploy entrypoints
   it found (never run), and the next step
   ("Merge Branch {hash12} on the project page.").

When it needs a decision the repository can't settle (which of two held ports a service takes,
whether a store is production data, which service is the entry point when two serve pages), it
asks the operator with `align` and ends its turn, rather than guessing; the answer comes back as
the next message. Its frontmatter says `proposes: definition` (§app.project-runtime/verb-playbooks).

A run that finds nothing to change commits nothing and ends "No change: the contract matches the
project." A rerun with nothing changed therefore leaves the branch and the definition byte for
byte as they were. Its playbook text tells it that it is a standing chat
(§app.project-runtime/onboard): it stays open after a proposal or "No change", and treats each new
message from the operator as a refinement to do even when nothing in the project changed (the test
runner, a setup step, a service, a port), changing only what the message names and keeping the
rest as step 3 does; it ends "No change" only when the message asks for nothing it can change. It never merges, pushes, touches the main checkout or its running
processes, starts anything outside the verbs, or runs deploy or production tasks.
Its contract reference names every key the parse accepts, `adopt` included (a slot-0 unit the
operator already runs, §app.project-services/adopt), which a project it onboards almost never needs.

## §app.project-runtime/software-card — The setup line on Running Copies

The project page has no Software card. What it showed of the registry now sits on the
**Running Copies** tab (§app.project-services/services-ui), at the end of the copy-limit card, as
one line saying whether the project's services are set up, read from the registry: a chip, then
"checked {time}" (when its definition was proven, else registered) where there is one, then the
line's buttons.

- **Registered**: "Services set up" (success), and **Change Setup…**.
- **Unregistered**: "Not set up yet" (warn), and **Set Up with a Chat**. Above the line, while the
  project was never set up, "Running copies aren't set up yet" and "A chat reads the project, writes
  how it runs and how its tests run, and proposes it on a branch for you to merge."
- **Conforming**: "Checking the services" (info).
- **Stale**: "Out of date" (warn), **Change Setup…**, and under it "Changed since: {paths}".
- **Failed**: "Setup failed" (error), **Change Setup…**, and under it "Failed at {check}: {detail}"
  (or the definition's error).

Set Up with a Chat and Change Setup… are the one way in to the project's standing Project verbs
chat (§app.project-runtime/onboard): the first press starts it (`POST
/api/projects/:pid/verbs/onboard`), with no note box, and says "The Project verbs playbook started
on {branch}."; every press after opens that chat at once, whatever it last did (working, waiting
on answers, proposed, merged, or ended with "No change"), and sends nothing: you say what to refine
by typing in it. Once that chat's worktree was removed or its build retired, the next press starts
a new chat on a new branch, told the earlier chats (§app.project-runtime/onboard). Wherever the button can't start or open the chat, it is not offered and the line
says why in one sentence, before any press, the same sentence a press would answer (`can.onboardWhy`,
from the same refusal as the start): archived ("{name} is archived. Unarchive it first."), the
folder on another machine or missing ("{name}'s folder is on {target}: the playbook runs only on a
local folder." / "{name}'s folder {root} is missing on this host."), or no Git ("Running copies are
set up on a branch: {name}'s folder isn't a Git repository." / "…: the repository has no commits
yet." / "…: its checkout is on a detached HEAD."). The button is never hidden without its
sentence. Under the line, each orphan, "{service} still
runs in {copy}, no longer declared." with an **Orphan** chip (warn); while a playbook run is live,
its strip (§app.project-runtime/run-progress); while one is proposed, **Merge Branch** or **Land**
(§app.project-runtime/merge) on the line and its review (§app.project-runtime/run-report) under it.
The per-service rows, the data resources and the "Proven …" line are not shown: each copy's row on
the same tab shows its services' ports, state and memory. With the registry not read yet, a
placeholder line; unreadable, "Couldn't read the services setup. {reason}".

At the tab's end, a **Recent** card, closed when the tab opens and shown only while the feed has a
line, holds the registry's newest 10 feed lines, newest first, each with its time, with the
project's onMerge notes (§app.project-services/on-merge) and deploy notes
(§app.project-services/deploy-status) among them; its summary says how many ("1 entry", "{n}
entries", or "latest 10").

## §app.project-runtime/review — A proposed run needs you

A verb playbook run (§app.project-runtime/verb-playbooks) that ends proposed waits on the operator, and
says so where the operator looks, so a finished turn is never mistaken for a finished run. While the
run is proposed, its session has an act-tier attention item (§app.overseer/attention-digest) of kind
`playbook-review`, dated by its last turn's end: "{Title}: merge {hash12} into {target}", or
"{Title}: its branch {branch} has no valid definition: read its report" when the branch's definition
is absent or invalid (for a playbook that proposes `deploy`, the hash is its deploy recipe's, and "no
valid deploy recipe" when the branch declares none; for one that proposes `release`, the hash is its
release setup's, and "no valid release setup") ({Title} the playbook's title, `target` the
branch the run's worktree merges into). So it lists in the sidebar's Needs you as the run's session
row, counts in the Overseer's "need you", and is a phone-notification kind, "Playbook needs you", on
by default (§app.notifications/delivery). The item goes only when the run leaves proposed: its branch
merged, its worktree removed, or the run working again (a new turn); never on a visit.

While the run is proposed, the project page shows a banner under its head, on every tab: "{Title}
proposes {hash12} on {branch}." with "Read it, then merge it into {target}." (with no valid
definition on the branch, "{Title} proposes changes on {branch}." with "Its branch has no valid
definition: read its report."); a run that proposes `release` names no hash there, since its hash
pins settings and playbook files together: "{Title} proposes a release setup on {branch}.", its action **Merge Branch** (§app.project-runtime/merge; none when
there is nothing valid to merge) and a link to the run's session, **Read Report**. The Needs-you row
of a `playbook-review` item carries the same button beside the row's link, and pressing the row opens
the run's session (§app.session-list/needs-you). A Setup chat's proposal (§app.project-setup/proposal)
raises the same item, banner and push, labelled "Project setup": "Project setup proposes the project's
setup on {branch}." (the banner's body and button are the Setup chat's own, read from its proposal,
§app.project-setup/proposal), the item's body "Read it, then merge it into {target}." (with no valid setup at its head,
"Project setup proposes changes on {branch}." with "Its branch has no valid setup: read its report."),
and its button is the setup proposal's own (on a project the queue serves, **Land**, which runs a dry
run of the head first when none passed; on one it doesn't serve yet, **Run Dry Run** with "Run a dry
run of {sha7} first: it merges only once its new checks pass." until a dry run of the head passed,
then Merge Branch; each through the Setup chat's route; "Reading the setup proposal." while it is read). The Setup
item goes as soon as its proposal does (§app.project-setup/proposal: its branch lands or merges, its
worktree is removed, or the current Setup chat runs a turn), at the next read of Needs you; on a
project the queue serves it stays while the approved branch waits in the queue, until it lands. The
same proposal read again keeps the time it was first listed.

A `playbook-review` row draws no chip (no Needs you row has one, §app.session-list/needs-you): where the
proposal stands is the row's kind word, said only to a screen reader and kept on its `data-kind-word`.
On a Setup proposal it follows the same reading of the proposal as the row's button, so the two can't
disagree, and it changes within about 5 seconds of a dry run starting or ending. The first line that holds:

| The Setup proposal | Kind word |
|---|---|
| Still being read | Proposed |
| Waiting in the merge queue | Queued |
| The setup on its branch doesn't read | Blocked |
| A dry run of its head is running | Running |
| No dry run of its head yet, on a project the queue serves (Land runs one first) | Ready |
| No dry run of its head yet, on a project the queue doesn't serve | Your turn |
| The dry run of its head failed | Failed |
| The dry run of its head was stopped or couldn't run | Your turn |
| The dry run of its head passed, and landing is refused | Blocked |
| The dry run of its head passed, and Land or Merge Branch is on offer | Ready |

Ready is true only where Land or Merge Branch is on offer. A dry run alone never takes the item away: the row stays listed
while one runs, its kind word Running, and nothing else about what lists or what the Overseer counts
changes. Any other `playbook-review` row's kind word is Ready when it can be merged, and Blocked when
it has nothing valid to merge (no hash, so no button).

## §app.project-runtime/merge — Merge Branch

`POST /api/projects/:pid/runtime/merge {hash}` finishes a proposed run: it runs Merge Branch on the
run's session (§app.project-overseer/coding-worktrees) with all of its refusals, after one of its
own: refused 409, merging nothing, when `hash` is no longer the one the branch proposes ("The
definition changed since it was shown: look again."). For a run whose playbook proposes `deploy`
(§app.project-runtime/verb-playbooks), `hash` is the recipe's own deploy hash at the branch's tip,
and the sentence is "The deploy recipe changed since it was shown: look again.". For one that
proposes `release`, `hash` is the release setup's own: a digest of the branch's `release` section
together with its release playbook folder's tree at the tip (§app.release/maker), and the sentence
is "The release setup changed since it was shown: look again.". A Setup chat's proposal is never
merged here: this route hands it to the Setup chat's own (§app.project-setup/proposal), with its
rules and refusals. A merge that is refused answers 409 with "The merge was refused: {its reason}".
With no run proposed it is refused 409: "No playbook run is proposed." It answers the registry, read
again. The Running Copies tab's setup line (§app.project-runtime/software-card) shows **Merge Branch** while a run is proposed, beside the banner's and the
Needs-you row's; each says, on a refusal, why under the button. Merge Branch, and its Land below,
passes only on the user's own click in Sova's page or a proven click from another of their computers
(§app.access/your-click): a script, a chat's shell, a card's command or an in-process call is
refused 403, merging nothing, with "Only the user merges a proposed branch…" and, for a chat, "Ask
them to press Merge Branch or Land.". A Setup chat's proposal handed on from here passes only from
the page on this computer. Once the project's merge queue is set up (§app/merge-queue), each of
these buttons reads **Land** and approves the run's branch in the queue (§app.merge-queue/approve)
at the tip its proposal was read at, instead of merging it, and answers "queued", not "merged"; and
the banner reads "Read it, then land it: it's checked on {target} first.". While the branch is in
the queue, its queue chip takes the button's place. The queue's refusals show under the button the
same way. A project whose queue isn't set up keeps Merge Branch as above, and "Read it, then merge
it into {target}.", until it is onboarded (§app.merge-queue/setup). A project whose definition
doesn't parse counts as set up and shows Land.

## §app.project-runtime/run-progress — The run as it goes

The Running Copies tab's setup line (§app.project-runtime/software-card) shows the live run of a verb playbook as a strip, from what Sova already keeps of
its session, with no tool of the run's own: a chip, "Working" (the live indicator) or "Idle"
("Waiting for your answers" while the run's region is waiting, "Proposed" while it is proposed),
how long since the run started ("under 1 min", "12 min", "2 h 5 min"), the session's outline "now"
line when it has one (as the session list reads it), and **Open Session**. While the run waits on
its open alignment questions, the strip says "{n} open questions in its session" in place of the
"now" line and links there as **Answer in Its Session**, where the alignment card takes the
answers.

## §app.project-runtime/run-report — The proposal, from what Sova read

While a run is proposed, the Running Copies tab's setup line shows what its branch proposes, read by the host from
the branch's `.sova/project.json` at its tip and the newest conformance of its hash, never
from the run's own words: each service (name, kind, scope, isolation method, slot 0's ports), each
data resource with its Sensitive chip, whether copies can be shared ("Shares {endpoints}",
"Never shared", or "Shares nothing"), the entry point ("Opens at {endpoint}{path}", or "No entry
point"), and the conformance ("Conformance passed (suite v{n})" with the measured memory of
each service, or "Conformance failed at {check}: {detail}", or "No conformance of this definition
yet"), the tests ("Tests: {run} · smoke: {selectors}", the command as one line, or "No test
command"), and the setup steps ("Setup steps: {id}, {id}, …" in the order they run, or "No setup
steps"). For a run whose playbook proposes `deploy`, the registry's read of the proposal also carries the
branch's deploy recipe as Sova renders it: for each target, in the order they run, every credential
check, plan step, build step, step and rollback step as an argv with this host's `${host.…}` values in
place (a name this host lacks shown unset, never guessed), its verify and its rollback; the setup
line shows it under the review. For a run whose playbook proposes `release`, it carries the branch's
release setup instead: the settings line (tag and scheme, the channels moved, a release commit or
tag-only, the gating checks, the quiet minutes, the playbook's folder), the manifest's steps grouped
"Before the checks", "After the checks, before Publish", "After Publish" and "After a Withdraw" (held
steps marked "Held for you", built-file steps marked), the playbook's files, or the problem when the
section, the folder, `release.json` or `PLAYBOOK.md` is missing or doesn't parse; the setup line
and the Releases tab (§app.release/tab) show it. A branch with no valid definition says why ("Its branch has no .sova/project.json." / "The
definition on its branch is invalid: {error}"). Under it, **Read Report** links to the run's session,
whose last message is its report.

## §app.project-runtime/verb-playbooks — Verb playbooks

A verb playbook is a playbook whose `PLAYBOOK.md` frontmatter says what it proposes,
`proposes: definition` (the project's `.sova/project.json`, §app.project-services/contract),
`proposes: deploy` or `proposes: release` (the `release` section with the project's release
playbook folder, §app.release/maker). The Setup chat's playbook, `project-setup`, says `proposes:
pipeline` (the `merge`, `release` and `deploy` sections with the release playbook folder), but it is
never run as a verb playbook run (below). `project-verbs` proposes `definition`. `verbs/onboard`'s `playbook` names one
by its id (lower case letters, digits and hyphens, else 400 "No playbook "{id}": a playbook id is
lower case letters, digits and hyphens."). The registry's run is keyed by the
playbook's id: it records the id, the playbook's title and what it proposes, and the run strip, the
review, the banner, the Needs-you item and Merge Branch name the playbook by its title and act on
what it proposes. A playbook without `proposes:` (or with any other value) is not a verb playbook,
and `verbs/onboard` refuses it: "{id} is not a verb playbook: its PLAYBOOK.md says no proposes:."

A verb playbook's run may ask the operator. Its session starts with align on, beside this
computer's default mode (§app.project-overseer/coding-mode), so a decision it can't make from the
repository (which of two held ports to use, whether a resource is production data) is an alignment
question, not a guess: its open questions are the session's `open-questions` Needs-you item and push
(§chat.alignment/session-mark), and the run's region waits (§app.project-runtime/onboard). Those
answers are the operator's: either Overseer's `sova_send` to a run waiting on them is refused,
and neither Overseer may turn align off on it while it waits (§app.project-overseer/coding-mode).

A project's releases and deploys are set up by its Setup chat (§app/project-setup), never by a run
of their own; the Setup chat is a coding chat of the project, not a verb playbook run, so it never
holds the project's run and a Project verbs run proceeds alongside it: a start of `project-setup`,
`release-maker` or `project-deploy` (`verbs/onboard` naming any of them) opens the project's Setup
chat instead, and no list of playbooks offers any of them. The two halves' questions, references
and checkers are the Setup chat's release and deploy halves (§app.release/maker,
§app.project-runtime/deploy-playbook).

## §app.project-runtime/deploy-standing — Each deploy target's standing

Each deploy target has a standing on this host, derived by one rule from main's recipe at HEAD, never
set by hand and never kept in the registry's statechart: **declared** while main's deploy declares
the target; **none** ("Not declared") for a target with history that main no longer declares.
`deploy.status` answers it per target (§app.project-services/deploy-status); only a declared target
can be planned.

## §app.project-runtime/deploy-playbook — The Project deploy playbook

`system-playbooks/project-deploy/` (§chat.playbooks/system-playbooks) holds the deploy half of the project's Setup chat
(§app/project-setup): nothing starts it on its own any more: `verbs/onboard` naming it opens the
Setup chat, the Playbooks dialog and every other list of playbooks leave it out, and Set Up Deploy
is gone
(§app.project-runtime/deploy-panel). The Setup chat follows it, on its setup branch with align on,
for how the project ships. It writes how the project ships, the definition's `deploy` and the
names in `host`, and nothing that doesn't trace to the operator's answer. It is interview-first: after
reading the state (`deploy.status`, the definition at HEAD) and the repository's deploy candidates, it
asks with align, before writing anything, for the targets and what each is, each target's branch, its
exact commands as argv (offering the candidates quoted, never inferring one), what builds, a host
variable name for every address, user and path, each credential's name, kind and read-only check
(never a value), the verify URL and status, the rollback (with the operator's reason when there is
none), the tests required, and any read-only plan steps. It never runs a deploy, plan, build, rollback,
verify or credential check, nor anything that reaches a target; the only verbs it calls are
`deploy.status` and `deploy.check` (on its branch, at most 3 runs). Its driver
`scripts/project-deploy.mjs` lists candidates (the deploy entrypoints the repository holds, read and
never run, the host names and targets declared), formats (`fmt`, the Project verbs canonical form) and
checks (Sova's parser plus a literal IP or user@host, a shell string inside an argv, or a
secret-looking value: problems, exit 1). The Setup chat's report lists each target, a trace of every
field to the answer that set it, the host values and env credentials this host still lacks, and the
check; the proposal is landed or merged as the Setup chat's (§app.project-setup/proposal).

## §app.project-runtime/deploy-panel — The Deploy panel

The project page's **Deploy** tab (`#/projects/<pid>/deploy`, after Releases,
§app.organizations/project-page) holds the Deploy panel at the tab's full width, headed "Deploy" with "Plans from Releases land
here." (and at its right "Setup {hash}", main's deploy hash in 12 mono characters, titled "The deploy
section's hash on main: it changes when the setup does"), the operator's view of how the project
ships, reading `deploy.status` every 5 seconds while the tab shows. The tab's label carries the live
dot while a deploy or rollback of one of its targets runs and the warn dot while an overseer's
request to deploy is open; the page keeps that dot current with a read of its own every 30 seconds
whichever tab shows (a project that declares no deploy answers not-found once, and is read again
only on Refresh Project), and takes the panel's newer read while the tab shows. With no deploy declared on main it says
"Main declares no deploy yet.", says in plain words what a deploy is and that the project's Setup
chat asks how each target ships and proposes it on a branch, running nothing, and offers **Set Up
with a Chat**; a main with no `.sova/project.json` at all reads the same, never a bare error. Once
main declares a deploy, the panel offers **Change Setup**. Both open the
project's Setup chat (§app.project-setup/start). While its setup branch is proposed, the panel shows
each proposed target's steps from the branch (§app.project-setup/proposal). Each target is a row: its name, its standing chip
(Declared, Not declared; §app.project-runtime/deploy-standing), the release it runs ("Runs
{tag}", "(withdrawn)" when it is; §app.release/deploy), its
about, its last deploy with a state chip (Deploying, the live indicator; Deployed; Failed; Verify failed;
Interrupted) and its line ("Deployed {commit7} · {url} answered 200", "Deploy of {commit7} failed:
{why}"), and an overseer's request ("The overseer asks: deploy {commit7} to {target}? {why}"). A
declared target offers **Plan Deploy** (**Open Plan** while a request waits); its plan shows its checks as
one line that opens to each check ("{n} checks passed", or "{k} checks passed · {m} let through", open from
the start when any is let through), what will run in a fresh checkout of the commit, and "Expires in {n} min"; a refusal says why, and when it
needs a typed reason it asks for it ("Let it through without passing tests, because", "… with main's
tree dirty, because") and offers **Plan Again**. Plan Deploy of {tag} on the Releases tab opens this
tab and plans its target here at the release's commit, with "Planning release {tag} ({commit7})." and
**Plan the Branch Tip Instead**; the hand-off is taken once the tab shows, never lost to the switch, and
nothing scrolls. A plan offers **Deploy {commit7}**, then a one-line
confirm ("This ships {commit7} to {target}: {about}. Everyone using it gets it.", the period added only when
{about} doesn't end its own sentence) with **Deploy Now** and
**Cancel**. **Roll Back** (outlined destructive, its title saying what it does) confirms the same way with
**Roll Back Now**; it is absent for a target that can't be rolled back. **Read Log** shows the last deploy's
log (200 lines, redacted), and **Dismiss Request** clears an overseer's request. An archived project
plans and ships nothing from here.

**Each target's facts** are a short list: **Target** (its name, standing chip and about),
**Running now** ("Runs {tag}", "(withdrawn)" when it is, and the verified commit) and **Last deploy**
(its state chip, its line and when it started).

**Step progress.** While a deploy or rollback runs, a card above the targets says so: the
**Deploying** chip (the live indicator), "Deploying {commit7} to {target}" ("Rolling back {commit7}
to {target}") with "· step {i}", and a stepper of its steps in order, each done, failed, running or
waiting: each step it has run, named by its id in the recipe ("2 · Upload"), then the one running
now. Only when this page shipped the deploy's plan does it know the steps still to come: then they
follow, waiting, the line reads "· step {i} of {n} · {step}", and a target that declares a verify ends
on **Check URL**. Otherwise the running step reads "Step {i}" and nothing after it shows:
`deploy.status` names only the steps that ended. The card goes once the deploy ends; its outcome is
the target's last deploy line.

**History.** Under the targets, while main declares any, a **History** card lists the targets' deploys
and rollbacks together, newest first, the newest 20, as `deploy.status` answers them with each
target named (§app.project-services/deploy-status), read again when a target's last deploy changes:
the commit in mono, the target, "Rollback · " for a rollback, its result (the URL check's status as
a chip, "200", with "{host} answered", when it ran one; else its state chip, "Rolled back" for a
rollback that succeeded, and "at {step}" for a failed step), its deploy id in mono, and when it
started (relative); its `title` the failure's detail. With none: "No deploys yet. Each one lists
here with its commit and result." Unread: "Reading the deploy history.", or "Couldn't read the
deploy history. {reason}".
