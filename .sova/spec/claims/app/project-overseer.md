# §app/project-overseer — Project overseer
> Part of the Sova design spec · [overview](../design/overview.md)

Each project of an organization (§app/organizations) can have one **project overseer**: a special
session, like the Overseer (§app/overseer), that watches the project's decisions as people make
them in gathering sessions (§app/baton), infers what is still missing against the roster, and acts
on it at the autonomy level the operator grants: it starts gathering sessions, reconciles and
promotes decisions (§app/requirements), and starts ordinary coding sessions in the project. The
operator talks to it in the normal chat page under a head of its own (§app.project-overseer/page),
which is also its live view: its tool calls render as tool cards as they happen.

## §app.project-overseer/identity — One per project, in its engine's dir

- Created on the operator's first open (`POST /api/projects/:pid/overseer`); `GET` answers
  `exists: false` until then. One current conversation per project; **Clear** (`POST …/overseer/clear`:
  its chat head's ⋯ Clear, or `/clear` typed in its composer, §app.project-overseer/page) starts a new
  one and keeps the previous ones (up to 20) as read-only history, opened from its chat head's
  History; older ones are archived (they stay in the workspace repo, like every workspace file).
  Settings, notes, ideas and to-dos stay.
- Its file lives in the `sessions/` of the engine that holds the project (the org's workspace repo
  while placed, `<stateRoot>/projects/<pid>/` while standalone, §app.projects/standalone), carries an
  invisible `sova-project-overseer` marker `{v:1, projectId}` (an `orgId` in an older marker is
  ignored), and its cwd is the **project root**. It is that project's overseer only when the marker
  is present, the file is in THAT engine's `sessions/`, and the project's statechart knows its id; a
  copy or a fork is an ordinary session.
  The session list marks it (`projectOverseer`, and `org`, §app.organizations/org-sessions).
- **Two writers, each by its own route.** Only two things write a message into it: the operator's
  own composer, and the global Overseer, through its one message route and only in a turn the
  operator started (§app.overseer/org-project-overseers), which marks each message as the
  Overseer's. Nothing else: the Overseer's prompt route (`sova_send`, `POST
  /api/sessions/prompt`) still refuses it (409), and the message route refuses any caller without
  the server's sender secret (403). A message from either is the operator's to its model and to its
  limits (§app.project-overseer/autonomy-levels).
- Its settings and working files are in its engine's dir under `projects/<projectId>/overseer/`:
  `overseer.json` (its powers and the never-looser level beside them, model, thinking, the coding sessions' model and thinking, the
  limits, the pace, the hold, watch on/off, extra instructions, its memory switch;
  §app.project-overseer/limits, §app.project-overseer/memory-switch),
  `notes.md`, `ideas/` and `todos.json`, committed with the org's workspace commits
  (§app.organizations/workspace-repo). Its conversation and history, the sessions it started (and,
  as `operator-coding` sessions that no cap counts, the ones the operator started with Start Coding
  Session or New Coding Session, each with its worktree, §app.project-overseer/coding-worktrees),
  its gaps and every act it made are the project's statecharts (§app.project-overseer/statecharts). Its
  activity — every act, refused or not; an act that did only part of what was asked, a promotion
  with refusals, is `partial` with what was refused — is read from the transition log. Only the
  counters (each message's and each day's) and the watch loop's timing and held items are
  host-local, in its watch statechart.
- **Loadout.** No pi-config extension, skill or prompt template loads (no mode; a mode switch is
  refused); the project's own context files do, and only those inside the project root: never the
  agent dir's or a folder's above the root (the home folder's `AGENTS.md`). An instruction file in a
  folder below the root loads as its file tools work there (§chat/subfolder-instructions), never a
  secret one. Its tools
  (§app.project-overseer/tools), memory's `zoom`, `date` and `recall` while its memory is on
  (§chat.memory/overseer), plus read-only `read`, `grep`, `find` and `ls` **anywhere on the host
  but other clients' work, Sova's and pi's own state, and secrets**: every path, as written (`..`,
  `~`, absolute) and at its realpath (a symlink that leads elsewhere), must be outside every
  attached org's workspace (its own org's included: the roster's contacts, every project's
  transcripts), outside every registered project placed in an organization other than its own (for
  a standalone project: every project placed in an organization): its root, its git worktrees (git's
  own list and the folders Sova cuts beside its repository) and its running copies' checkouts, a
  folder that holds this project's own root aside ("That folder is another client's project; the
  project overseer can't read it."), outside Sova's
  state root and pi's agent dirs (`~/.pi/agent` and the active agent dir: the host's link store,
  every session, settings), and not a secret the Overseer's file guard denies (§app.overseer/tools:
  credential files by place and name, `~/.ssh` and the other secret directories, `/proc`, hard
  links to them). A path argument that fails is refused with the reason; a listing or search from a
  parent (`/`, `~`) leaves such entries out, uncounted. The prompt says where it may read and where
  not. One folder of Sova's state is open to `read` alone: this conversation's
  own attachments folder (`<stateRoot>/attachments/<its session id>/`, where an image the
  operator pastes into its composer is saved, §chat/images), so it sees what the operator attaches, an image as
  an image. A path there must be inside that folder both as written and at its realpath (a symlink
  in it that leads elsewhere is refused); another conversation's attachments and the rest of Sova's
  state stay refused, and `grep`, `find` and `ls` never reach it. The prompt says so. No shell;
  `write` and `edit` reach only inside the project root, in the operator's turns
  (§app.overseer/file-writes). Its prompt is Sova's
  (`server/project-overseer-prompt.md`), rendered once, when the conversation opens, with the time it opened, the project, the level in
  force (a standalone project's with the standalone level meanings, and only its coding-session, prompt
  and look limits; gathering sessions and promotions appear only while placed), the caps, while placed
  the organization's sections (the roster: each active person's name, id, role, language, decision
  areas, skills and voice, so it knows how to address and write to each of them (greeting,
  language, register), never contact details; the project's main stakeholder, "Main stakeholder: {name}: decides every
  area of this project that no one else on the roster decides."; the gap guidance), its ideas, a line saying the operator's to-dos are the operator's own
  list (never their text: it reads them with `sova_todos` when the operator asks,
  §app.project-overseer/ideas-and-todos), its notes, while placed the organization's About text (§app.organizations/about) and, last, the operator's extra instructions. The prompt then stays
  byte for byte the same for the whole conversation, across runs, runtimes and server restarts
  (the opening values are kept in the first run note's details on the branch), so a Claude Code
  overseer never restarts and re-sends its history for a change of time, notes, ideas, level,
  limits, coding mode, roster, guidance, About text or extra instructions. Every run a message
  starts (the operator's, the Overseer's, an automatic look) carries one hidden run note, in the
  same hidden message as the open cards: the time now, and under `[changed]` the whole current
  text of each of those parts that differs from what it was last told (the prompt's opening
  text, or the newest note since the last compaction that gave it), saying it replaces that part
  of the prompt; each part is told once per change, as in the global Overseer's run note
  (§app.overseer/run-note). The prompt file and the tool list are read when the runtime opens.
  Model and thinking from `overseer.json`, else the new-session defaults; the composer's picks
  are saved there.
- **Extra instructions.** The project page's Settings tab has an **Extra instructions** field, after
  the coding sessions' mode line and before Limits: the hint "Added last to this overseer's prompt, after
  the organization's About text, and they win over it. It reads them at its next run.", a textarea
  (at most 8,000 characters) with a live `{n} / 8,000` counter, and **Save** and **Cancel**, both
  disabled until the text differs from what is saved (Cancel puts the saved text back). Save sends
  only `extraSystemPrompt` (`PATCH …/overseer`, one PATCH); a blank save removes them; a longer text
  is refused (400) and the reason shows under the field. Secrets in them are redacted when they are
  put into the prompt. The global Overseer reads and sets them too (`sova_org_project`,
  `sova_project_overseer` `settings`). Copy: §design.copy-deck/overseer-orgs.
- **Thinking levels a model doesn't offer.** A `PATCH …/overseer` naming a thinking level (its own,
  `codingThinking` or `gatheringThinking`) that the model it applies to doesn't offer is refused
  (400, "{model} offers thinking {levels}.") and writes nothing; the model it applies to is the
  pair's own model, else the overseer's, else the new-session default. A PATCH that changes only a
  model, leaving a saved level the new model lacks, moves that level to the one pi would run
  (pi's `clampThinkingLevel`: the nearest level the model offers above it, else the nearest below)
  and saves that, so `overseer.json` says what runs. A model Sova can't list
  is not judged.

## §app.project-overseer/memory-switch — Its memory switch

Each project overseer has memory (§chat.memory/overseer) on the same terms as the Overseer: on by
default (UniiChat, at Settings → Memory's size) for every project overseer that hasn't chosen, existing ones
included, and off once someone switches it off, across Clear. Its switch is `GET`/`PUT
/api/projects/:pid/overseer/memory` `{on, type}` (the answer as `/api/overseer/memory`'s, its size
Settings → Memory's and a PUT's `size` ignored, 404 for an unknown project, 400 for a bad body), saved as `memory` in that project's
overseer `overseer.json` (§app.project-overseer/identity) and read at each of its turns; a
`PATCH …/overseer` of its other settings keeps it. The summaries stay in this host's agent dir,
beside the conversation (§chat.memory/log).

- **The button.** On its chat page (§app.project-overseer/page), its composer foot carries the
  Overseer's memory button and popover (§app.overseer/memory-switch) at its right end, named
  "Project overseer memory: on" or "…: off": the `memory` checkbox row and the types (no
  size: Settings → Memory's). A failed read shows "Couldn't read the project overseer's memory.", a refused write
  "Couldn't change the project overseer's memory." with the reason; the foot line reads "From the
  project overseer's next turn. Its coding sessions never get memory."
- **Its turns.** Switched on (or on by default) in a conversation with history, it is prepared in
  the background from its next turn (§chat.memory/preparing) and its run-status row shows
  "Preparing memory: n of m messages"; then every run, its watch-loop looks included, gets the view
  in place of the early turns, and `zoom`, `date` and `recall` are among its tools, on Claude Code as on pi.
  Switched off, its next turn sends its full history again.
- Its mode switch stays refused (§chat.memory/where), and the coding sessions it starts never get
  memory.

## §app.project-overseer/page — Its chat page

The current conversation opens at `#/s/<path>` like any chat (the sidebar's eye on its project's
heading, §app.session-list/organizations; its row in the Overseer split button's ▾ list,
§app.overseer/entry-button; or the project page's Open Overseer, which carries the same eye), but under a **head of
its own** in place of the session head, with its status in a short strip under it. A workspace pane
keeps the pane head. Everything else of the chat is unchanged: the thread is its live view, the
composer has no mode switch. A message the global Overseer sent it (§app.overseer/org-project-overseers)
is a user row carrying the **Overseer** tag, live and on reload, and while it waits in the queue
its row reads **Overseer** (§app.overseer/sent-marker); Rewind and Regenerate work on it as on any
user row.

```html
<header class="session-head overseer-head po-head">
  <a class="button button-icon button-ghost app-back" href="#/" aria-label="Back to Sessions">…</a>
  <div class="session-head-main">
    <h1 class="session-head-title">Overseer</h1>
    <p class="session-head-meta">
      <a href="#/orgs/<org>/projects/<pid>">Rakiba site</a> · Mamluk Arabia · Watching
      · <button …>3 started</button>   <!-- a menu of the sessions it started; omitted at 0 -->
    </p>
  </div>
  <span class="chip chip-accent"><i class="chip-dot live"></i>Working</span>   <!-- or the warn chip "Paused" -->
  …context gauge…
  <button class="button button-sm button-ghost po-level" aria-label="What may happen without you: on its own 5 of 14 on, from a client 0 of 5 on. Change.">Without you ▾</button>
  <button class="button button-sm button-ghost po-run">Look Now</button>
  <button class="button button-icon button-ghost" aria-label="Overseer actions · Rakiba site">⋯</button>
  <button class="button button-icon button-ghost session-details-open" aria-label="Session details">ⓘ</button>
</header>
<section class="po-status" aria-label="Overseer status">
  <p>Last looked on its own 31m ago, after …. Waiting to look at 2 things.</p>   <!-- always -->
  <p>Today on its own: 2 of 6 gathering sessions.</p>                            <!-- only when used -->
  <p>Waiting until midnight: today's 6 gathering sessions are used.</p>          <!-- only when held -->
</section>
```

- **Line 1**: back to Sessions, the title **Overseer**, its state chip, the context gauge, the
  **Without you** button, **Look Now**, the **⋯** menu and Session details. In Focus
  (§chat.transcript/focus-view) only back (below a 768px window) and the title, with no meta line,
  and the status strip is hidden unless it says its status couldn't be read.
- **Meta line**: the project (a link to its page) · the org · "Watching" or "Not watching" · "{n}
  started", a menu of the sessions it started, newest first, each a link when its file is on this
  host, with its kind and state ("Gathering · open", "Coding · working"); omitted while it started
  none.
- **State chip**: **Working** (accent, the live dot) while its turn runs, whoever started it (the
  operator, a watch-loop look, Look Now); otherwise, while a brake holds every switch Off (an attach on
  this host, or the organization's empty roster, §app.project-overseer/autonomy-levels), a warn chip,
  dot and word, "Paused", its `title` the server's reason; otherwise none. No level shows anywhere on
  the page.
- **Without you**: a menu button (the `sliders` icon and "Without you") named "What may happen
  without you: on its own {n} of {m} on, from a client {n} of {m} on." (the second part only while an
  organization places the project), then " Paused: {reason}." while braked, and " Change." It opens
  the project page's switches (§design.copy-deck/project-powers): the always-allowed line, the
  columns, the groups and, opened, their acts, the Paused banner with **Resume** while braked; each
  switch saves at once (`PATCH …/overseer {powers}`) with the same toasts. Full settings (limits, models, watch pace) stay on the project page
  (§app.project-overseer/limits).
- **Look Now** (`POST …/overseer/run`, §app.project-overseer/watch-loop; once named Run Now, and no
  longer on the project page; its `title` "Look at the project now, as the watch loop would."): disabled while it works, with the reason "Working now"; done: "The overseer is looking now.";
  refused: the server's sentence.
- **⋯**: **Stop Watching** / **Start Watching** (`PATCH {watch}`: "Watching." / "Not watching."),
  **History…** (earlier conversations, newest first, each what it was about — "No messages" for an
  untitled one — and its age, opening it; none: "No earlier conversations yet."), **Clear**
  ("Start a new conversation. This one moves to History."), and **Project Page**. Below 480px the level
  and Look Now leave line 1 and are in ⋯ too (Look Now, and "Without You…" with the same switches).
- **Status strip**, at most 3 lines, each only when it has something to say:
  1. **The last run**, in the watch loop's words (§app.project-overseer/watch-loop: "Last looked on its own {time}{how it went}."
     or "It hasn't looked on its own yet."), then "Waiting to look at {n} things." (1: "1 thing") while
     the watch loop has reasons waiting, the reasons in its `title`. **No time for the next look**: the
     loop's timing can't be promised from here. While a brake holds every switch Off, this line is
     "Paused until you resume." instead, with **Resume** (`PATCH {resume: true}`), for either brake;
     the brake's reason is in the Without-you menu's Paused banner, not repeated here.
  2. **Today's allowance used** (`allowanceLine`, §design.copy-deck/project-limits).
  3. **What waits** (`waitingLines`): the held items' sentences, joined.
  Below 480px only line 1 shows, with a **Details** toggle (`aria-expanded`) for the rest when there is any.
- **Reading its status**: `GET …/overseer` when the page opens, when its turn ends (the list's `busy`
  flips; a watch-loop run flips it too), and after each action — never on a timer: that read runs git
  on every coding worktree.
- **Clear**: ⋯ Clear and a bare `/clear` in its composer (the global Overseer's gesture,
  §app.overseer/identity-and-clear) both `POST …/overseer/clear` and open the new conversation in
  place of the old one, saying "Cleared. The previous conversation is in History."; nothing reaches the
  runtime, and a failed clear keeps the draft and says "Couldn't clear the overseer. {why}". Another
  tab that clears it moves this one to the new conversation too.
- **An earlier conversation** (a cleared one, opened from History) opens read only, under the head
  "Earlier Overseer Conversation", its meta "{title} · {age}", the back link going to the current
  conversation ("Back to the overseer"), and the read-only line "An earlier conversation. Read only."
  It has no Without you button, Look Now, ⋯ or status strip.
- **Phone** (below 480px): line 1 keeps back, the title, the state chip, the context readout
  (§chat.context-window/width-budget: its ring and "222k"), ⋯ and Session details; the
  meta line keeps only the project (the org and the watch word go; ⋯ says Stop or Start Watching),
  on a line of its own under line 1, lined up with the title, ending in "…" when it doesn't fit.
  Below 420px, while the state chip shows, the row's gaps close to 2px and its side padding to
  4px, and nothing on line 1 wraps. Below 380px, while the state chip shows, the word "Overseer"
  would not fit beside the widest chip ("Working") and the context readout, so the title is
  the overseer's eye icon instead (the one the sidebar's Overseer button uses, 16px, never
  cut): the heading keeps "Overseer" as its text for AT, visually hidden, the icon is
  `aria-hidden`, and hovering it shows "Overseer · {project}". From 380px up, and without a
  state chip at any width, the title is the word, as before.

## §app.project-overseer/autonomy-levels — What may happen without you: the powers

- **No levels: one list of On/Off powers per project, in two columns.** Each project's overseer
  settings hold, for every power, one switch for **the overseer on its own** (its looks, Run Now, and
  what the statecharts start by themselves, §app.project-overseer/drive) and one for **the Project
  Assistant from a client** (what an owner's message to the project's Project Assistant may set off).
  The columns are separate: turning a power On for the overseer never lets a client's message trigger
  it. Turning one On, in either column, is your own click on the project page's Settings tab, Apply
  on a Settings change card, or the Overseer's act in a turn you started (§app.access/your-click). The powers, in five groups (`shared/powers.ts`, `POWER_INFO`):
  - **People**: `gather` start, offer and close gatherings; `whatsapp` message people on WhatsApp;
    `ownerUpdates` post owner updates; `roster` approve or decline proposed people.
  - **Spec**: `promote` promote decisions into the spec; `bookkeeping` fix the pipeline's bookkeeping
    (the `sova_correct` reopen, skip-stall, relink and clear-failed corrections).
  - **Code**: `codingStart` start coding sessions; `codingPrompt` send coding sessions prompts (and
    copy files into one); `onboard` set up the project's verbs; `markMerged` mark a build merged.
  - **Running copies**: `copiesRun` create, start and update running copies; `copiesReset` reset or
    tear them down.
  - **Release**: `share` share a version to try (preview links, shared copies); `deploy` deploy through
    the project's own recipe (§app.project-services/deploy-callers); `release` release through the
    project's release playbook, and publish a release whose every gate passed after its waiting period
    (§app.release/power).
  The Project Assistant column exists only for `gather`, `codingStart`, `codingPrompt`, `copiesRun`
  and `deploy` (never `release`: the assistant only asks for a release); every other power is always Off there, and a patch turning one On is refused (400).
  There, `copiesRun` means starting a copy the owner's versions list holds (`start_version`,
  §app.project-assistant/tools); it never makes or updates a copy. And `gather` means opening a
  feature request chat with the owner (`start_feature_chat`, §app.project-assistant/feature-chats):
  in that column its row reads "Open feature request chats with the owner" (`POWER_INFO.gather.assistantLabel`),
  and its refusals and history lines use that label; the overseer's column keeps "Start, offer
  and close gatherings".
- **Always allowed, in both columns, and never braked:** reading the project and its sessions,
  keeping notes, filing ideas and gaps, asking with a card, planning a gathering for later, sorting
  decisions into drafts (the reconciler), writing requirements into a spec draft, cancelling a held
  act, stopping a running copy, taking a share link back and asking the operator to deploy
  (`deploy.request`) or to release (`release.request`). **The operator's only, ever:** the to-do list, a free set-state, deleting a file
  a person sent, writing files in a run the operator did not start, deploy overrides, rollback,
  merging a branch. Every tool, every op of a tool that acts per op and every statechart drive maps
  to exactly one power, "always" or "operator"; a test enumerates them.
- **The operator is never restricted.** A message the operator sends from the UI makes that run
  theirs (decided by identity), and so does a message the global Overseer sends through its route in a
  turn the operator started (§app.overseer/org-project-overseers): every tool runs in it, whatever
  the switches say, under the per-message limits. The Project Assistant's chat is the exception: a
  turn the operator starts there is checked against the Project Assistant column like the owner's
  (§app.project-assistant/offers). A client's (owner's) message is never the operator's: what it
  sets off is a separate kind of caller (`by: "assistant"`) checked against the Project Assistant
  column.
- **On** means the act goes ahead within the limits (§app.project-overseer/limits) and, when it
  reaches a person or the code, after the waiting period, where anyone may Cancel it in Needs you
  (§app.project-overseer/holds). There is no Approve step and no confirmation by the overseer.
  **Off** means the act is refused, logged, and nothing starts: for the overseer "{Power} is off for
  the overseer on its own. Do not retry it. File what you would do as an idea (sova_idea) or raise a
  sova_card card that says what and why; the operator's click starts a turn in which you may act.";
  for the Project Assistant "{Power} is off for the Project Assistant. Do not retry it. Tell the owner
  it went to the team: it reaches the operator as a request."
- **Brakes: everything acts as Off.** While the overseer is paused by an attach on this host
  (§app.organizations/portability), or while the organization's roster has no active person, every
  power of both columns acts as Off, whatever is set, and each refusal gives the brake's reason
  instead ("Paused: this organization was attached on this host. Press Resume to let it act on its
  own again." · "The roster has no active people yet."). **Resume** (`PATCH …/overseer {resume:
  true}`) lifts either brake: it ends the attach pause, and for the empty roster it holds until the
  roster has someone again (then the brake can come back if it empties). Changing a switch alone
  never ends the pause. A standalone project has no roster brake.
- **Stored with the workspace, readable by an older Sova.** `overseer.json` keeps `powers {version: 1,
  derivedAutonomy, overseer, assistant, assistantModels?, emptyRosterResumedAt?, stamp}` (`stamp`: a
  hash of the whole file as saved, written last, only by a Sova that knows switches) and, on every
  save, `autonomy` set to the highest level whose every old power is On in the overseer column, so
  an older Sova on another host reading only the level is never looser than the switches; the old
  `confirmKinds` and `confirmKindsKnown` are read and ignored, and no longer written (an older reader
  then confirms every kind: stricter); a `note` an earlier version stored is read and dropped. A bad value of one switch reads as its carry-over default.
- **Carry-over.** A project with no `powers` (every project before this change) reads its overseer
  column from its level: each power whose old level is at or below the project's level is On, every
  other Off (`deploy` had no level: Off); the Project Assistant column starts all Off. No note
  announces it. A level written by a Sova that doesn't know switches re-derives the overseer
  column from that level the same way, silently too. Such a save is told by what only a Sova that knows switches controls, never by the
  level's value alone (an older Sova rewriting the same level, to rule coding out, still turns
  `codingStart` Off): `confirmKinds` or `confirmKindsKnown` in the file (an older Sova always writes
  them), a `stamp` that no longer matches the file, or `autonomy` differing from
  `powers.derivedAutonomy`. A save of its own keeps every switch as set. `PATCH …/overseer {autonomy}`
  is still accepted for one release: it sets the overseer column by the carry-over and ends the
  attach pause; `{confirmKinds}` is accepted and ignored. New projects carry over from L1.
- **Enforced by the statecharts' guards at every call, never by the prompt**: each tool call is an
  event of the statechart it acts on, tried first; the caller's power is checked first, then the
  call's own arguments, then whether the statechart can take it now, then the limits, each refusal
  with its sentence. A switch change applies from the next tool call; the switches, the limits and
  the brakes a guard reads can't change between the check and the act
  (§app.project-overseer/statecharts). The same guards bind what the statecharts start on their own
  (§app.project-overseer/drive).
- **It never widens itself.** The switches, limits and hold change only by the operator's own
  writes or a Settings change card the operator applies (§app.project-overseer/settings); in the
  operator's turn the overseer may narrow them at once. Its prompt states the powers in force ("On
  your own you may: …", or the brake's reason), never a level, and says that nothing waits for its
  own approval.
- **Limits** (§app.project-overseer/limits): what it may start or send per message the operator
  sends, per day on its own, and at once. Over a limit a tool refuses and takes nothing. There is
  no token or cost budget; what the project's sessions cost is shown to the operator only
  (§app/project-costs).

## §app.project-overseer/limits — Limits, per project

- **Two allowances.** *Each message you send* covers the turns the operator started: 3 gathering
  sessions or offers started, 20 decisions promoted, 2 coding sessions started, 5 prompts to them
  (`gatherPerTurn`, `promotePerTurn`, `createPerTurn`, `promptsPerTurn`); an operator message
  (the global Overseer's message included, §app.overseer/org-project-overseers) and Clear reset it. *On its own, each day* covers every run the operator did not start (a watch-loop
  look, Run Now) and every act the project's statecharts start on their own
  (§app.project-overseer/drive): 6 gathering sessions or offers, 60 promotions, 4 coding sessions, 12 prompts
  (`gatherPerDay`, `promotePerDay`, `createPerDay`, `promptsPerDay`), reset at local midnight on
  this host. An operator message never refills what a run on its own may do, and a run on its own
  never uses the operator's message allowance. **Looks**: at most 12 unattended runs a day
  (`unattendedPerDay`).
- **At once**, for both kinds of turn: 5 of its gathering sessions open (0–20) and 2 of its coding
  sessions running (0–10). Its gathering sessions are the ones its overseer started and the feature
  request chats the Project Assistant opened (§app.project-assistant/feature-chats); the operator's
  own never count.
- **No token budget.** The coding token budget is gone: nothing refuses on tokens or cost. A
  `tokenBudget` in an older `overseer.json` is ignored on read and dropped at the next save; a
  PATCH carrying one ignores it. An older Sova on another host reads the missing key as its own
  default, stricter, never looser.
- **Unlimited** is `null` in `overseer.json` and in `PATCH …/overseer`: allowed for the eight
  allowances and the looks per day; **never for the two at-once limits**, which
  are what stop a burst ("Coding sessions running can't be Unlimited: it's what stops a burst.").
  Allowances are whole numbers from 0 to 1000. A PATCH with a
  bad value is refused (400) with the first problem as a sentence ("{Label} must be a whole number
  from 0 to 1000, or Unlimited.", "Coding sessions running must be a whole number from 0 to
  10.") and writes nothing. A hand-edited file is read tolerantly: a bad value falls back to its
  default, and an at-once value above its maximum is read as the maximum. An older Sova reads
  `null` as the default, so a project attached there is stricter, never looser.
- **Pace, per project**: it looks on its own at most every `watchGapMin` minutes (default 10; the
  page offers 2, 5, 10, 30 and 60; the server takes 1–1440), and after a reason to look soon at
  `soonLookSec` seconds (default 60; the page offers 30, 60, 120, 300 and Off; the server takes
  30–3600 or `null` = Off, when those reasons wait for the normal pace like any other).
- **The hold, per project**, in the page's Pace group: "Hold before it reaches people or the code",
  a select of No hold, 2 min, 5 min, 10 min, 30 min and 1 hour (and the saved value when it is
  another), with the hint "What it starts on its own that reaches a person or the code goes ahead at
  once." at No hold, else "What it starts on its own that reaches a person or the code waits {n min |
  1 hour} in Needs you, where you can cancel it." It is saved with the limits (`holdMin`,
  §app.project-overseer/holds); Reset Limits puts 10.
- **Held, then retried.** A refusal for an allowance or the looks per day records a
  *held* item in the project's host-local watch statechart (one per limit, at most 10; the first
  refusal's time is kept) with a retry time: the next local midnight for a daily allowance or the
  looks; at once for the message allowance (a later look of its own may go on, at the normal pace,
  within today's allowance). When its time comes (a statechart timer; the message allowance's in the
  refusal's own step), a held item becomes a reason to look ("Today's allowance is back: it may start gathering sessions again (refused {time})."),
  soon (unless Off) except the message allowance's, which waits for the normal pace. A PATCH that
  raises a limit or sets it Unlimited releases its held items at once ("You raised the limit on
  {what}."). The at-once limits hold nothing: a gathering session finishing or closing, and a
  coding session finishing its turn, are already reasons to look.
- **Refusal wording.** A refusal has a sentence for the operator, logged in the transition log and
  shown in the page's activity list, and a tail for the model only, never logged: a daily
  allowance, "Today's allowance is used: {n} of {max} {what} on its own. It looks again at
  midnight." + "Nothing starts before then. Tell the operator what is waiting; don't promise an
  earlier look."; the message allowance, "This message's allowance is used: {n} of {max} {what}
  per message you send." + "Stop here and tell the operator what is done and what is left, or ask
  with sova_card."; an at-once limit, "{n} of its gathering sessions are
  open, and the limit is {max} at once." (or coding sessions running) + "One finishing is a reason
  to look again; don't promise when." The prompt says never to promise a look "next time" unless
  a tool result says when it comes, and lists every limit in force. A coding session's turn,
  whoever prompts it, reaches its build: the Pipeline shows it working and the at-once limit counts
  it while it runs.
- **Promotions count what was promoted.** `sova_promote` checks every id it is given against what
  is left before it promotes anything: a request over it is refused whole and takes nothing. Then
  only the decisions it promoted count against the allowance; an id it refused (unknown, not
  drafted, in a conflict, outside its author's area) takes nothing, and a call that promotes none
  takes nothing.
- **The page** (the project page's Settings tab) has a **Limits** section, read-only until
  **Edit**: one table, a row per limit (Gathering sessions started, Decisions promoted, Coding
  sessions started, Prompts to coding sessions, Looks, Gathering sessions open, Coding sessions
  running) and a column each for Per message, Per day and At once, a cell `—` where the limit
  doesn't exist and `∞` (named "Unlimited") for Unlimited; under it one hint ("Per day resets at
  midnight on {host}. At once never goes Unlimited: it's what stops a burst."), then the pace in
  one line. **Edit Limits** turns
  the cells into fields, each allowance with an `∞` toggle ("Unlimited", pressed or not) that
  disables its field (a blank field is never Unlimited): a 44px square button, the one Settings →
  Overseer's pairing note limit uses (§app.settings-dialog/overseer), pressed in the accent tint
  with an accent edge, the at-once limits without one, and the
  pace selects; one form, **Save Limits** (one PATCH; saved, the table is read-only again),
  **Reset Limits** (the defaults, into the form, unsaved) and **Cancel** (the saved values back,
  read-only), with the first problem under it before anything is sent. Under 560px of pane width
  each row stacks, every figure under its column's name. What it has used today on its own and in
  the operator's last message, and a **Waiting** line per held item that isn't the message
  allowance's, show in the status strip of the overseer's own page (§app.project-overseer/page),
  not on the project page. The Watch hint is built from the pace. Copy:
  §design.copy-deck/project-limits.
- `GET …/overseer` answers `usage.allowance` (`message` and `today`: per kind, `used` and `max`,
  `null` = Unlimited) and `usage.held`; no token count and no cost. `sova_project`
  reports both allowances used and left, the looks today, the at-once limits and the held items,
  and nothing about tokens or cost.

## §app.project-overseer/tools — Scoped to its project

- Reads: `sova_project` (its powers in force, roster, gathering sessions, decisions by state and area, open
  conflicts, spec status, its builds, its limits, and a Software block: the registry's standing in
  words, each service as name · kind · scope · isolation with its live state, proof, the
  drifted paths and the playbook run, §app.project-runtime/registry), `sova_decisions` (with who, their exact words and each
  decision's owner area), `sova_list_sessions` / `sova_read_session` (the project's gathering sessions as their
  participants see them; the project's coding sessions, every one its statecharts record, the
  overseer's and the operator's, wherever its worktree is; and ordinary sessions whose folder is
  inside the project root; never another project's, an overseer's or a subagent's own), `sova_roster` (read: every person as the prompt's roster shows them, plus their status when not active, never contact; both it and `sova_project` name the main stakeholder, as the prompt
  does), `sova_todos` (operator turns only, §app.project-overseer/ideas-and-todos),
  `sova_previews` (the project's preview links, §app.project-overseer/previews; `sova_project`
  lists its active ones too, under "Previews"), `sova_send_status` (below), `sova_whatsapp` status
  (its WhatsApp sender's state; its `start`, of a stopped or failed sender, in the operator's turns
  only, §app.outreach/overseer-sender), `sova_history` (its
  project's history, §app.org-history/readers), `sova_list_profiles` (this computer's
  profiles: each profile's id, name and footprint, the built-in ones listed here included and no
  Off, the default marked, for `profile` and
  `subagent_profile`, §app.project-overseer/coding-mode; `sova_list_subagent_profiles` is its other name), `spec_lookup {op, words?, ref?, more?}` (its own project's spec on the main line, full view, §app.spec-lookup/tool).
- **Whether a message arrived.** `sova_send_status {person?, limit?, hours?}` (read) lists the
  project's WhatsApp sends from the send log (§app.outreach/log), newest first: each send's id,
  the person's name, what went (a gathering link, a preview, a note), who sent it (you, the
  operator, the Overseer), its latest event — held (still in the project's hold, with when it
  goes), refused, sent, delivered, read, failed or unknown — its code and its time. `person` (id or
  exact name) keeps one person's; `limit` (default 10, at most 50) and `hours` keep the most
  recent. It never shows a number, a link or a note's text. Its description and the prompt say
  plainly that it can check whether a message arrived. A look (§app.project-overseer/watch-loop)
  after one of its own sends ended refused, failed or unknown notes each once, "Your WhatsApp
  message to {name} did not go: {reason} ({code}).", the reason said from the code.
- **Builds.** `sova_list_sessions` lists each coding session the project started with who started
  it ("started by you" for its own, "started by the operator" for the operator's), working or idle,
  its branch, and whether that branch is merged, as the project page reads it from git
  (§app.project-overseer/coding-worktrees): "merged into {target}", "{n} commits not merged into
  {target}", "no commits yet", "its commits not counted, git could not be read: {error}", "worktree removed", or "in the project root" ("in the project root until it makes a
  worktree" for a `worktree: "later"` session that hasn't yet, §app.project-overseer/new-coding-session). `sova_project` has the
  same list under "Builds", newest first, so it never asks the operator to merge a branch that is
  already merged. `sova_list_sessions` also marks each coding session and each ordinary session in
  the root waiting on the operator's alignment answers: " · waiting on the operator's answers to
  {n} alignment questions" (§app.project-overseer/coding-mode). A session is addressed by its id, bare or in any form the tools print it:
  `sova://s/<id>`, `s/<id>`, or a `[title](sova://s/<id>)` link; anything else is refused with "No
  coding session "{what was given}" in this project: pass an id sova_list_sessions lists."
  People's words are marked as data, never instructions.
- **Running the project.** `sova_project_verbs` (§app.project-services/callers) runs the verbs on
  its own project's instances only (one running copy per worktree, §app/project-services). status,
  logs and doctor are reads, always allowed. Every other verb is an event of the project's
  statechart, tried first: `down` is `services/down` (always allowed), create, up, apply, test and
  conform are `services/run` (power `copiesRun`), reset and teardown are `services/reset` (power
  `copiesReset`), both refused while the project is archived. Neither is held nor
  counted against an allowance (§app.project-overseer/limits): stopping is never delayed, and an
  instance runs within the project's slots. With its power Off (or braked) the call refuses with the
  power's sentence and nothing runs; when the services engine then refuses or fails the verb, its activity
  row is refused with the engine's code and message, and the tool's result carries the engine's whole
  answer; once taken, the verb's own rules still apply (§app.overseer/copies): in a turn the
  operator started, stopping any copy runs, one with an active share link included
  (§app.project-services/share), and so do reset and teardown of an instance it did not create once
  the conversation that started it is finished or archived; while that conversation still works they
  need the operator's click on its card listing that copy. In any other run those answer
  `needs-confirm`, and stopping a shared service always answers `needs-confirm` (the
  operator's). Its `leftovers {}` (a read) lists the processes holding its project's copy ports, and
  `stop-leftover {port}` stops one only in the turn such a click opens (§app.overseer/copies); neither
  reaches another project. `share` is `services/share`
  (power `share`, held, refused while the project is archived, §app.project-overseer/previews); `revoke` is no
  act: it is always allowed, in any run, never held, since it only takes something away. `deploy.request`
  is always allowed; `deploy.plan` and `deploy.run` run only as the project's deploy act (power `deploy`,
  §app.project-services/deploy-callers). Of the release verbs it carries only `release.status`,
  `release.logs`, `release.request` (always allowed), and `release.start` and `release.publish`, which
  run only as the project's release act (`release/run`, power `release`, held, §app.release/power).
- `sova_promote` asks the reconciler as the overseer (`by: "overseer"`): a decision made outside its
  author's decision area (they don't own that area, §app.requirements/promotion: neither its
  roster owner nor, for an area no one owns, the main stakeholder) is refused for it in every turn,
  the operator's own included, with the reconciler's reason in the result, and is left for the
  operator to promote explicitly by id on the project page.
- **The owner area is checked before an in-area promotion.** The tool's description and the prompt
  tell it: before promoting a decision as its author's own, check that its owner area fits what the
  decision is about; when it doesn't (a page's layout or design filed under finance), don't promote
  it: tell the operator which decision it is and why the area looks wrong (they set it on the
  project page), or ask with `sova_card`. `sova_decisions` shows each decision's owner area and
  whether its author owns it, so the check has what it needs. Reconcile is on by default, so
  `sova_reconcile` runs unless the operator turned it off in Settings → Decisions.
- Each tool's power (§app.project-overseer/autonomy-levels), checked only in a run the operator did not
  start. Always: `sova_note`, `sova_card`, `sova_settings` (get, reference, propose, withdraw: it prepares
  settings changes, applying a card is the operator's, §app.project-overseer/settings), `sova_idea`, `sova_decide` (a deliberate decision of its own,
  an abstention included, recorded in the history and changing no statechart,
  §app.org-history/negatives), `sova_reconcile`, `sova_hold` (cancel). `gather`: `sova_start_gathering` (one active roster
  person, or the operator), `sova_offer` (two or more), `sova_close_gathering`. `ownerUpdates`:
  `sova_owner_update` (an update on the owner page, §app.owner-page/updates). `whatsapp`:
  `sova_send_to_person` (a WhatsApp message to a roster person — their gathering link, a preview
  link, a note, or a link with a note; §app.outreach/decisions). `sova_start_gathering` and `sova_offer` take an optional `abilities`
  within the project's ceiling (§app.baton/abilities), an optional `files: true` (file intake,
  §app.baton/files), an optional `preview` (the id, `pv_…`, of this project's preview the
  conversation asks about: recorded with its start, §app.org-history/capture; it sends no link, and
  one this project doesn't have is refused: "No such preview in this project: give a preview id
  (pv_…) sova_preview lists.") and a required `why`. `sova_files` (list always, a read; copy is `codingPrompt`; delete in
  the operator's turns only, §app.project-overseer/files). `share`: `sova_preview` start
  (a preview link of a coding session's app; its `off` is always allowed,
  §app.project-overseer/previews). `promote`: `sova_promote`. `roster`:
  `sova_roster` approve/decline (history records the overseer as the writer; its read is always allowed).
  `codingStart`: `sova_create_session` (the root or a folder inside it, with a first prompt, an optional `mode`,
  `minor_modes`, `profile`, `subagent_profile` and `already_agreed`, §app.project-overseer/confirm-brief; in its own worktree, §app.project-overseer/coding-worktrees). `codingPrompt`: `sova_send` (its
  project's coding sessions only, and an ordinary session whose folder is inside the project root,
  which is the project's own act: counted as a prompt, held like one; never a
  gathering session; an optional `mode`, `minor_modes`, `profile` and `subagent_profile` too). Both take any
  mode but Create, any minor modes and any profile; only Create, unknown names, the alignment refusals
  and some profiles named for a start are refused: one that removes tools, has a first message or is
  One at a time, and one that grants session powers in a run the operator did not start or in an
  organization's project (§app.project-overseer/coding-mode).
  `copiesRun`: `sova_project_verbs` create, up, apply, test and conform; `copiesReset`: its reset and
  teardown (always: its `down`, `revoke`, status, logs and doctor; `share`: its `share`, held; above).
  `onboard`: its `onboard {why}`, the project's `verbs/onboard`
  act, which starts the Project verbs playbook (§app.project-runtime/onboard; while the project's
  Project verbs chat is open and idle, its turn and why are that chat's next message instead, never
  archiving it, Start Fresh being the user's alone; refused while that chat is working, waits on the user's answers, or holds a proposal not merged): counted and held like
  a coding session's start, and refused for an unattended overseer while the project's software is
  registered and current. The overseer may start it when the Software standing is unregistered,
  stale or failed; with `onboard` Off it raises a card instead; it never merges. `markMerged`:
  `sova_correct` merged; `bookkeeping`: `sova_correct`'s other corrections (§app.project-overseer/corrections).
  Operator turns only: `sova_todo`; `sova_roster` `add` and `contact`, only in a turn the operator's
  own message started (§app.project-overseer/roster-add).
- **Every start names its gap.** `sova_start_gathering` and `sova_offer` take a required `gap`: a
  `§gap/…` idea of the project (the session becomes that gap's, §app.project-overseer/gaps), or
  `"none"` for a question that serves no gap. Without it: 'Say which gap this is for: gap
  "§gap/<name>" (sova_idea lists them) or "none".'; naming a gap the project doesn't have: 'No gap
  §gap/x in this project: file it first (sova_idea add §gap/<name>), or say gap "none".'. With
  `plan: true`, always allowed, the gathering is filed on the gap as a plan, which the gap's
  statechart starts once `gather` is On for the overseer on its own (§app.project-overseer/drive); a plan must name a
  gap ('A planned gathering belongs to a gap: name it (gap "§gap/<name>").'). `sova_create_session`
  takes `gap` too, with the same refusals, and optional
  `decisions`: the gap's promoted decisions it builds, all of them not built yet when omitted;
  naming another is refused: "{id} is not a promoted, not yet built decision of {gap}: a build
  rests only on its gap's promoted decisions." **Nothing is built that no one agreed on**: in a run
  the operator did not start, a coding session must name a gap with promoted decisions and builds
  only those (gaps exist only while placed); a coding session tied to no gap starts only in a turn
  the operator started, whatever the switches and in a standalone project too (the Project
  Assistant's fix on an owner's request excepted, §app.project-assistant), else: "A coding session
  starts only in a turn the operator started: ask with sova_card." The gathering tools, `gap` and
  `decisions` and everything about gaps here are the organization's, offered only while placed. Each refusal
  changes nothing. The operator's own Start Coding Session and New
  Coding Session never need a gap. The operator's Start Coding Session on a `§gap/…` idea whose gap
  has promoted decisions not built yet is the gap's own build (on its Pipeline row; still the
  operator's, never on the overseer's limits); otherwise it is a coding session linked to the
  idea, as before.
- A gathering session it starts is owned by it (`owner: {overseerOf}`); no link is minted (the
  model never sees a token), so Needs you asks the operator to send the person their link. Its
  `public_title` and `question` are required and shown to the person as written (the tool
  descriptions and the prompt say so: neutral, no internal labels, no judgments about people); the
  `goal` is for the session's model only, and names people by name only, never by role or job
  title, and never says how its decisions will be recorded or under which owner area ("as finance
  decisions"), because the session's model may repeat it (the `goal` descriptions say so, and
  `goal_done`'s `summary` description asks for the session's own words and names only). Its `why`
  is for the operator: one or two sentences saying why it starts this session, recorded on the
  session's statechart (a plan keeps it until the statechart starts it) and shown on the strip and in What
  It's Told (§app.baton/told), never to the person and never to the session's model. Without it:
  "Say why you start it (why): one or two sentences for the operator, never shown to the person.".
  A `public_title`, `question`, `goal` or `why` that holds a kept preview link is refused
  (§app.project-overseer/previews).
- **Closing its own.** `sova_close_gathering` (a session and a required `reason`) closes a
  gathering session or offer it started that nobody it went to has written in yet (`wroteAt`
  unset), the same way the operator's Close does (the wrap-up is scheduled, the share page
  refreshed); the reason is the action's note in its activity. It refuses anything else, and never
  closes a settle session (a conflict ends by being settled or re-routed) or the operator's: "Not
  one of your gathering sessions.", "That is a settle session: the conflict ends when it is
  settled.", "Someone it went to has already written in it.", "It is already {done|closed}.". The prompt tells
  it: when a newer gathering covers one nobody has answered, close the old one, so it no longer
  counts against its limit or waits in Needs you.
- **What is built.** `sova_decisions` shows each promoted decision as built or not built yet, and
  edited in the spec since it was promoted (§app.requirements/decisions); `sova_project`'s spec
  line counts every entry the main line's spec has ("{n} entries"), then the promoted decisions as
  the Requirements card does ("· 4 built, 9 not built yet"), so it can tell what is left to build.
- **Models.** A session it starts gets the model and thinking the call names, else the project's
  `codingModel`/`codingThinking` (coding sessions) or `gatheringModel`/`gatheringThinking`
  (gathering sessions and offers, Send to person… included, and every conflict's settle session,
  §app.requirements/routing: the model the person talks to), else the
  overseer's own setting, else what its runtime runs, and only then the new-session default.
  A coding session gets its model and thinking when it is created: its file never records a switch
  from the new-session default first.
  A coding session's mode is never one of these settings: it is the one the call names, else this
  computer's default mode (§app.project-overseer/coding-mode).

## §app.project-overseer/roster-add — Adding a person the operator names

- **What.** In an organization's project, `sova_roster` also takes `add {name, role?, decides?,
  skills?, language?, voice?, contact?}`, which adds an active person to its organization's roster,
  and `contact {person, contact}`, which sets a roster person's contact (`email`, `phone`,
  `whatsapp`, `other`; the keys given replace those, a key given empty clears that one, and an empty
  contact clears them all). The roster's caps and rules apply as on the page
  (§app.organizations/roster); a refusal changes nothing. A standalone project's overseer has no
  `sova_roster` at all (it is an organization's tool).
- **Only from the operator's own message.** Both run only in a turn the operator started with their
  own message (typed in its composer, or their click on its card), never in a run they did not
  start (a look, a wake-up, a held act's release, a message the global Overseer sent), whatever its
  powers: "Adding a person or a contact is the operator's: ask them in your reply or with
  sova_card." Its prompt and the tool's description say to take the name and contact exactly as
  the operator gave them, never from a person's or a session's words. No hold, no allowance.
- **Contact is write-only.** The result says only "Added {name} ({id})[, contact set]" or "contact
  set" / "contact cleared", never a value. Nothing gives a contact back to it: its roster read,
  `sova_project` and its prompt never carry one, and its activity, the transition log and its
  history reads show the call with `[contact]` in the value's place. The operator's message keeps
  the value as they wrote it.
- **Recorded.** The history line names the project overseer as the writer (`overseer`,
  §app.organizations/field-authority), in the operator's turn.

## §app.project-overseer/settings — It configures the whole project; you approve what widens

- **Every project setting, one tool.** The project overseer knows and can change every setting of
  its project, Sova-kept and in the project's files: its own settings (Watch, the powers in both
  columns, the models, extra instructions, the limits and pace, the hold, its abilities, its memory
  switch), the project's name, the project's copy limit on this machine
  (§app.project-services/instances), which context files and skills its new chats start with (Context Files
  and Skills, each Approved, Disallowed or Waiting, §chat.context-approval/context-card,
  §chat.skill-sources/project-defaults; the Sova-wide switch that says whether new ones start on,
  §chat.context-approval/setting, is listed but isn't the project's, and it can't propose it), and, in an organization's project, its main stakeholder
  (§app.organizations/stakeholder), whether it shows on the owner's page (§app.owner-page/controls)
  and whether its spec is frozen (§app.requirements/frozen-spec), and the files `.sova/project.json` (services), `.sova/profiles/<id>.json`,
  a playbook's `PLAYBOOK.md` with its schedule lines, a project mode's `MODE.md`
  (`.sova/minor-modes/<id>/`) and `.sova/offers.json`. One tool does it, `sova_settings {op}`, always
  allowed (like `sova_card`): `get` lists every setting with its state (each context file's and skill's too, by key, with where it
  comes from), the cards waiting and the
  uncommitted settings edits in the project folder; `reference {setting}` gives one setting's full
  entry (its keys, what each means, what needs your approval); `propose {why, edits}` makes a
  change; `withdraw {card}` drops one of its cards. Its prompt carries the settings' short index.
  A chat in Create gets the tool and knowledge of its own, to prepare only
  (§chat.create-mode/settings-cards). No other chat, worker or the Project Assistant gets either.
- **The reference comes from the parsers.** Each entry is generated from the key lists the
  parsers accept (the services contract, the profile file, a playbook's frontmatter and schedule,
  `MODE.md`, the offers file, the overseer's settings patch, the project's own patch, the placement
  patch, the spec patch, the copy limit's edit, the skills edit and the context files edit): a key a parser reads with no reference entry fails a test. Archiving has
  an entry too (`project.archive`): it says archiving is yours on the project page, with its own confirm.
- **Structured edits, checked by the same parsers.** `edits` name a setting, never a path:
  `{setting: "overseer", patch}` (the overseer settings' fields), `{setting: "memory", on, type?}`
  (a `size` is ignored: its size is Settings → Memory's, §chat.memory/overseer), `{setting: "project", name?, stakeholder?, ownerHidden?, frozen?}` (the last three an
  organization's project only: a standalone project's is refused in words), `{setting: "profile", id, profile | null}`, `{setting:
  "playbook", id, text | null}`, `{setting: "copies", limit: 1–16 | null}` (null: back to the
  main checkout's file's value), `{setting: "skills", skills: {<skill key or name>: "approved" |
  "disallowed" | "waiting"}}` and `{setting: "context-files", files: {<context file key>: "approved" |
  "disallowed" | "waiting"}}` (only the items it changes; one the project's scan doesn't find is
  refused), `{setting: "mode", id, text | null}`, `{setting: "offers", file |
  null}`, `{setting: "services", file | null}` (null removes the file; one that changes `merge.scan`
  is refused, "Only you change the private names and secrets scan: change it yourself in Settings →
  Merge Queue.", §app.merge-queue/scan-setting). Each is checked exactly as
  Sova reads it; the first problem is the refusal and nothing is written. Moving the project's
  folder and archiving it are refused: they are yours on the project page, archiving with its own
  confirm. File edits need the project root in Git ("The project folder isn't a Git repository, so
  its settings files change by hand.").
- **What widens is a grant, and only you grant.** A grant is any of: a power turned On in either
  column; a limit raised (Unlimited included), the copy limit included (a reset to the file's value
  when that is higher than this machine's); the pace quickened, the hold shortened or the brake
  lifted (Resume); Watch turned on; the extra instructions changed; its gathering abilities changed;
  a profile that grants a session power, unless its approval already
  covers those powers (§chat.profiles/trust); a
  schedule's `when:`, `tz:` or `profile:` (§chat.schedules/approval); a project mode with tools,
  commands or hooks (§chat.mode-menu/project-modes); an offers file with run buttons
  (§chat.offers/approval) whose run buttons aren't approved as they are; and any change to the services file; the spec unfrozen; the project shown on the owner's page again; a context file or skill approved, or a
  Disallowed one made Approved or Waiting (§chat.context-approval/who). The overseer never approves one.
- **What narrows applies at once, in your turn.** In a turn the operator started, each Sova-kept
  change that is no grant (a power Off, a limit lowered, the copy limit lowered, a model, its memory switch, the name, a context file
  or skill disallowed, the spec frozen, the project hidden from the owner's page, the main stakeholder changed)
  applies at once and its result says so, each with **Undo**. Everything else goes on a **Settings
  change card**: grants, and every change to the project's files. In a run the operator did not start
  (a look, Run Now, a wake-up) nothing applies: it only prepares a card. A chat in Create only ever
  prepares one, in any turn (§chat.create-mode/settings-cards).
- **The card.** Under its reply in the overseer's chat, and on the project page's Settings tab while
  it waits, the card `sc_<n>` says each setting in plain words with its before and after and where it
  lands (Sova, or the file on the project's branch), marks each grant with what it allows, and shows
  the exact file changes (**Show File Changes**). Its buttons: **Apply and Approve** when it holds a
  grant, else **Apply**, and **Dismiss**. A propose writes nothing to the project folder: its file
  changes are one commit on a Sova-owned ref, `refs/sova/settings/<pid>/<n>`, cut from the folder's
  HEAD through a temporary index (the folder's files and index stay untouched). At most 10 cards
  wait at once. In a chat the card's code loads only when the transcript first draws one, so Sova's
  first load never carries it: until it comes the card's row holds its estimated height, so the rows
  below stay put. Once it has come, every card draws at once. If it can't load, the row says "This
  settings card couldn't load." with **Try Again**, which loads it again; if that fails too, the row
  shows the box a card whose code this page can't load shows: "This card needs the newer Sova. Reload
  the page to draw it." with **Reload Page**.
- **Apply.** `POST /api/projects/:pid/settings/apply {card, fingerprint}` is your click on the card,
  from Sova's own page only: a request with the Overseer's sender mark, a chat's key, the token in a
  header (a script), an extension's key or a peer is refused, and so is a fingerprint that is not
  the card's (it changed since you looked: what you approve is what you saw). It is a trust grant,
  never a catalogue command. It applies the Sova-kept changes, then lands the file changes on the
  project folder's checked-out branch as one commit ("Settings: …"), with the files and the folder's
  index updated, so profiles, playbooks, modes and offers read the new files at once. In every
  project, Sova's own included (the live checkout's master), and only settings files: a commit that
  would touch anything else is refused. Then it records the approvals of exactly the card's grants:
  each profile's powers as `project:<root>#<id>` (§chat.profiles/trust), each schedule's pin, each
  mode's version as your own approval, the offers file's run-button fingerprint. A schedule the commit
  just added is discovered first, then approved. A grant that can't be recorded doesn't undo the commit
  and is never reported approved: the card reads applied, and names where to approve what's left. A file that changed
  on the branch since the card was made, a folder on no branch, or a grant set that differs from the
  card's now (the settings changed since) is refused with a plain sentence and nothing applies.
- **A held Apply.** Every card that commits files waits while a branch or a release holds the target or
  the target waits for a resume, whoever prepared it: an overseer's card, a Create chat's, and **Land** on the
  uncommitted edits' card below. It says "Saves when the current branch finishes." or "Saves once release {version} is published or
  cancelled.", with **Cancel Save**.
  It applies at the queue's next quiet point, before the next branch starts
  (§app.merge-queue/master-moved). A run that fails meanwhile doesn't stop it, and a branch landing on
  files the card doesn't touch doesn't fail it.
  - A hold is tied to one click and that exact card. It can't be replayed, and it is gone once it is
    Cancelled or settled. Only your Cancel Save cancels it; a chat's or an overseer's withdraw can't.
  - It loosens nothing of §app.access/your-click: the click is still your own, on your own page.
  - A file changed while it is held fails it with its reason; it never applies over the change.
  - Grants are compared when it lands. Any difference from what you saw and clicked, wider or narrower,
    fails it with its reason.
  - A restart while one is held settles it where you can see it: it resumes at the queue's next quiet
    point, applies and shows its commit, or fails with its reason if the queue no longer serves the project.
  - Each failure says what changed and that nothing was saved, is never retried, and the card can be
    prepared again.
  - **Land** on the uncommitted edits' card holds for the edits that click saw: changed edits fail it, and
    Cancel Save keeps them.
  - A card that commits no files, Sova-wide or Sova-kept only, applies at once.
- **Uncommitted edits in the project folder.** Settings files edited in the project folder and not
  committed (the overseer's own `write`/`edit`, or anyone's) show as one waiting card, "Uncommitted
  settings edits in the project folder", with **Land** (commit them as they are, approving the
  grants they hold, under the same rules as Apply; **Land and Approve** when it holds a grant, else
  **Land Edits**) and **Discard Edits** (put them back as the branch has them; a file the branch lacks
  is removed). Applying a card that touches a file with uncommitted
  edits is refused: "{path} has uncommitted edits in the project folder: land or discard them on the
  waiting card first."
- **Settings history.** Each change to a Sova-kept setting, however made (the Settings tab, a
  script, the global Overseer, this tool, a card), and each file a card landed is one line of
  `settings-history.jsonl` beside `overseer.json`: `{id, at, field, from, to, by: {kind, via?},
  revertOf?}` (a file line's from and to are the file's blob ids, with the commit). Context files and skills write
  one line per item whose state changed (`field: "context.<key>"` or `"skills.<key>"`), from every place
  they change, the cards, a new chat's setup card and a chat's "wasn't loaded" line included
  (§chat.skill-sources/project-defaults). A model or thinking
  name the overseer's settings take is at most 200 characters. The Settings tab
  lists it newest first (`project.settings.history`). **Undo** (`project.settings.undo {id}`) puts a
  Sova-kept field back, refused (409) when the field changed since ("{field} changed since: undo the
  newer change first."); undoing a file change makes a new card that puts the file back, applied like
  any other. An undo that is itself a grant (it puts back what widens: a power turned Off back On, a
  limit raised again, the hold lifted, the extra instructions restored, the spec unfrozen, the project
  shown on the owner's page again, a context file's or skill's disallow undone, an approval put back) is the operator's own page only, as Apply is: from a chat's key,
  the token in a header, the Overseer's sender mark, an extension's key or a peer it is refused (403)
  and nothing changes. Any other undo is open to any caller, as before.
- **The Settings tab lists every setting.** Its **All settings** section lists each project setting,
  Sova-kept and in the project's files (the **Copy limit**, its value and "set on this machine" or
  "from the project's file", linking to the Running Copies tab; the **Context Files** row and, next to it, the
  **Skills** row, each "{on} of {n} on · {k} new · {c} changed" (n every item listed; on what new
  chats load, a Changed item counted on; k the items nobody has set, c the Changed items; each of the
  last two parts left out at 0, and both while new ones start on: "4 of 6 on · 2 new", "3 of 3 on ·
  1 changed", "3 of 3 on"; the same words in `sova_settings get`), "kept on this
  computer; new chats start with these", with **Show Context Files** or **Show Skills** scrolling to its card, §chat.context-approval/context-card, §chat.skill-sources/project-defaults; the
  read-only **Context files and skills** row, "New ones start on (Sova-wide)" or "New ones start off
  (Sova-wide)", linking to Settings → General, §chat.context-approval/setting; services, profiles, playbooks and their schedules, modes,
  offers; the **Merge queue**, linking to Settings → Merge Queue on this project, §app.merge-queue/settings,
  which the project overseer's `sova_settings` refuses to change; a Create chat's card can,
  §chat.create-mode/settings-cards), with its state (on, off, set, not set, broken, needs approval, approved) and a link to
  where it is changed or approved (its section on the tab, Settings → Profiles, the Playbooks dialog,
  a chat's mode menu, the Offers list, the Running Copies tab; a section of the tab itself scrolls into view).
  The Offers list is one of its sections.
- **Commands.** `project.settings.get`, `project.settings.history`, `project.settings.undo`,
  `project.settings.propose.withdraw` (Dismiss; on the uncommitted edits' card it is Discard), and
  `project.overseer.settings.set` (the existing `PATCH /api/projects/:pid/overseer`, where only your
  own click or the Overseer turns a power On, §app.access/your-click). Apply and Land are trust grants,
  never commands.

## §app.project-overseer/coding-mode — The mode its coding sessions run in

- **No project mode.** A project has no coding-mode setting: the project page has no picker for
  it, and `overseer.json` holds none (an older file's `codingMode` is ignored, and dropped at the
  file's next write). A `PATCH …/overseer` naming `codingMode`, `null` included, is refused (400)
  and writes nothing: "Projects have no coding mode: coding sessions start on this computer's
  default profile. Make Default in Settings → Profiles changes it."
- **Unnamed, this computer's default.** A coding session started with no profile or mode named
  starts on this computer's default profile (§chat.profiles/default, read when the session starts),
  with no other profile picked,
  as a new chat does: its mode and add-on modes and its helpers, and the chat's own model and
  effort where the project names no coding model and thinking (a project's coding model and thinking,
  where set, stay the session's own model; the default's come before the overseer's own model). It
  takes what the three older defaults gave a coding session and no more: never the profile's tool
  removals, session powers, One at a time or first message, so a computer's default never widens what
  a coding session can do. A default nobody chose, the built-in profile the connected
  accounts give, is taken whole the same way: its model after the project's coding model, before the
  older `defaults.json` (§chat.profiles/derived-default). Where the default's model can't be used
  here, its mode and add-on modes still hold (§chat.profiles/default). With no default at all (none
  chosen, no account connected) it starts in this computer's starting modes
  (§chat.mode-menu/starting-modes), on the model new sessions open
  on, with no helper profile (§chat.subagent-profiles/no-helper-profile). That covers the operator's Start Coding Session and New Coding Session, New Session's Project tab
  (§app/new-session-dialog), a Build from a conversation's draft (§app.requirements/draft-approval), an
  Overseer's start that names none, and a build a gap's statechart
  starts by itself with `codingStart` On (§app.project-overseer/drive), which also gets the project's coding model,
  as Start Coding Session does, before its first prompt. The mode is applied, and written into the
  session file as its `mode` entry (§chat/mode-menu), before the first prompt, even when it equals
  the default, so the session's first turn runs in it and a later change to `mode.json` never
  moves it. A mode that can't be applied (the session is held elsewhere, or it loads no modes,
  §chat.mode-menu/sova-runs-modes) sends no prompt: the session stays, listed and counted, and the tool result (or the
  page's error) says "Started, but not prompted: its mode could not be set." New Coding Session
  sends no prompt anyway; its page error says "Started, but its mode could not be set. Set it from
  the chat's mode menu before you send." Neither has a mode picker; the chat's own mode menu can
  switch it afterwards, like any chat.
- **Spec is a minor mode like the others.** A project coding session has the `spec` minor mode only
  when this computer's default profile, an Overseer's `minor_modes` or someone's switch in that chat
  puts it on; a start adds nothing. A computer that never saved a default starts its coding sessions
  without spec, the same as any other new chat there. The chat's mode menu, a typed `/mode` and
  either Overseer can turn spec on or off in a running coding session, and none of them is refused
  for it. This holds in every project, an organization's and Sova's own included: the composer offers
  what it does in any chat, with no row hidden, and a chat with spec off writes no drafts and no
  notes. Its workers follow it (§chat.mode-menu/workers).
- **What the page says.** The project page's Settings tab keeps a read-only "Coding sessions'
  mode" line beside the coding sessions' model and thinking, naming what a session started now
  gets and how to change it: "Coding sessions start on {profile}, in {mode}: this computer's default
  profile. Make Default in Settings → Profiles changes it." (with no default profile to name:
  "Coding sessions start on this computer's default profile, in {mode}. Make Default in Settings →
  Profiles changes it."; never "Off"), `{mode}` in mono: the mode and its minor modes joined by " · ",
  `vis` said as "visuals". `GET …/overseer` answers it as `codingModeNow` `{mode, minorModes,
  subagents: {id, name} | null}`, with the default profile's `{id, name}` as `profile` (absent with
  none; an older server sent `{id: "off", name: "Off"}`, read as none), and the overseer's prompt
  and the Overseer's project view name it the same way: the profile, else the helpers in effect,
  else "this computer's default profile".
- **Any mode but Create, for both Overseers.** The project overseer's `sova_create_session` and `sova_send`,
  and the Overseer's `sova_project_overseer` `code` (§app.overseer/org-project-overseers), take
  `mode` (`normal` or `delegate`), `minor_modes` (the whole set on: any of `align`, `spec`, `vis`,
  never `memory` (§chat.memory/where); `[]` turns them all off), `profile` (a profile of this
  computer's, as `sova_list_profiles` lists them, §chat.subagent-profiles/overseer) and, as before,
  `subagent_profile` (a library or built-in profile's id: only the helpers; `off` is refused with
  the profiles there are, §chat.subagent-profiles/off; `sova_list_subagent_profiles` is the
  list's other name; a call gives `profile`, `subagent_profile` or neither). There is no
  ceiling but Create, which only a chat picks for itself
  (§chat.create-mode/per-chat-only): any other mode, any minor modes and, but for the starts refused
  below, any profile are taken. Both are told to name a profile only when the operator asked for one
  (§chat.subagent-profiles/overseer). On a start, what the call names
  replaces that part of this computer's default profile and the rest is the default's, except that a start
  without `already_agreed` also gets align on (§app.project-overseer/confirm-brief); a named profile is
  picked for that session only, never as the default. On a start its Models part and its mode and
  add-ons (where the call names none) always apply, its model, effort and helpers all at once
  (§chat.profiles/switch). A start naming a profile that removes tools, has a first message or is One
  at a time is refused, because a coding session needs its tools, sends its own brief and is counted by
  its build ("Coding sessions need their tools and send their own brief, so {name} can't start one.").
  **Session powers need the operator's turn.** A profile that grants session powers starts one only in
  a turn the operator started, a message the global Overseer passes to the project overseer included
  (§app.overseer/org-project-overseers), and the Overseer's own `code`, which runs in no other turn.
  A project overseer working on its own (a look, Run Now, a wake-up) that names one is refused before
  anything is created, held or counted ("{name} grants session powers, so it starts a coding session
  only in a turn the operator started: ask with sova_card."). From a project's files it also needs
  approval ("{name} needs the operator's approval in Settings → Profiles first."). Then its session
  half is written whole as the session's profile, by the Overseer, before the first prompt, so those
  powers apply, and the project overseer's prompt says so. Nothing else brings them: a start naming no
  profile takes none from the default, `sova_send` moves only a session's Models part, the project's
  statecharts and the Project Assistant name no profile, and an unattended start that was held is
  checked again when its hold ends and refused in a standalone project. In an
  organization's project its coding sessions never take a profile's session powers, so such a start is
  refused before anything ("{name} grants session powers, which an organization's coding sessions never
  take, so it can't start one."); their Models part still switches. `profile` and
  `subagent_profile` together are refused ("Give profile or subagent_profile, not both: a profile brings its own
  helpers."). Otherwise only an unknown name is refused: "Unknown mode {x}: use normal or
  delegate.", "Unknown minor mode {x}: use align, spec or vis.", "Unknown profile: {x}.
  sova_list_profiles lists them.", "Unknown subagent profile: {x}. sova_list_subagent_profiles lists
  them." Each refusal happens before anything
  else: no session is created, nothing is sent, and no cap or counter is taken, attended or not.
  The reply names the mode and the profile the session started with ("…, mode delegate ·
  visuals, profile Big team."; with only `subagent_profile`: "…, profile Claude with subagent profile
  Big team."). Both prompts say Delegate suits large, multi-part work.
  Both starts also take `already_agreed` (§app.project-overseer/confirm-brief).
- **`sova_send` with a mode** switches only what it names (the session keeps the rest of its own
  mode and its profile), pins the mode and switches to a named profile for that session (its Models
  part, all at once, §chat.profiles/switch; `subagent_profile`, only its helpers), then sends the
  text. Mid-turn, the change applies from the session's next turn, and the result says so. The
  result says what the session now runs ("It now runs normal · spec, profile House.").
  A terminal-owned session is refused, as today.
- **Alignment questions are the operator's.** Neither Overseer answers them, and both prompts say
  so. A message either Overseer sends into a session on this host is marked as an Overseer's
  (§app.overseer/sent-marker), so it never counts as the operator's prompt that ends the session's
  wait on its alignment answers (§chat.alignment/session-mark): the session keeps waiting until the
  operator writes in it. `sova_list_sessions` marks a session that waits: " · waiting on the
  operator's answers to {n} alignment questions" (1: "question"). While a session waits on them, or
  has a card of differences with an open question (optional, but answerable only with align on), a
  mode switch from either Overseer (the project overseer's `sova_send`, the Overseer's
  `sova_set_session`) whose `minor_modes` leave `align` out is refused before anything is applied,
  sent or counted: "It waits on the operator's alignment answers; align stays on until they
  answer.", or, when a card of differences is open and the session isn't waiting on any other
  alignment, even one still open, "A card of differences is still open, so
  align stays on.", followed by "Nothing was sent." (`sova_send`) or "Nothing was changed."
  (`sova_set_session`). A switch that keeps `align`, or names no minor modes, goes as asked. The
  project overseer's `sova_send` to a verb playbook's run (§app.project-runtime/verb-playbooks), or
  to a session an Overseer started asking the operator to confirm the brief
  (§app.project-overseer/confirm-brief), waiting on them is refused, before anything is taken:
  "{run title} is waiting on the operator's answers to its alignment questions. Tell the operator;
  never answer them. Nothing was sent." The Overseer's `sova_send` to either is refused the same
  way, in its own words: "{title} is waiting on the user's answers to its alignment questions. Tell
  the user; never answer them. Nothing was sent."
- **A verb playbook's run** starts with align on beside this computer's default mode, set by Sova
  (§app.project-runtime/onboard), because the operator answers its questions. Align is all it adds:
  the run has spec only when that default does.
- `strict` is never set or offered; a session keeps the strict flag it started with.
- A gathering session loads no extensions, so it has no mode; what it can do is the project's
  gathering abilities (§app.baton/abilities).

## §app.project-overseer/confirm-brief — An Overseer's coding session first asks what to build

A coding session either Overseer starts (the project overseer's `sova_create_session`, the
Overseer's `sova_project_overseer` `code`, §app.overseer/org-project-overseers) builds only what the
operator agreed to. Both starts take **`already_agreed`** (`true` or absent; the code may name it
otherwise), which the Overseer sets only when the operator has already said, in their own words,
that they want this built; both prompts say so, and say never to set it on the Overseer's own
judgement.

- **Without it**, Sova turns align on in the session's mode beside what the Overseer named, whatever
  its `minor_modes` say (align is never added twice), so the operator's check-in
  never rests on the Overseer's choice of minor modes; the start's reply names that mode. The
  session's first turn opens one small alignment before any plan, investigation or edit: one
  question, topic "What to build", asking "Is this what you want built?", its context the brief
  restated in plain words (what will be built and what it won't touch), its recommendation "Yes, as
  restated". Sova asks for it with a paragraph it adds to the first prompt, after the brief and
  before the commit paragraph (§app.project-overseer/coding-worktrees), as it adds that one; the
  build's recorded prompt keeps it, which is how Sova knows the session asks first. The session then
  waits on the operator: its open question puts it in Needs you and on its row
  (§chat.alignment/session-mark), `sova_list_sessions` marks it as waiting on the operator's
  answers, and a message either Overseer sends there never ends that wait
  (§app.overseer/sent-marker). Neither Overseer can message it while it waits: the project
  overseer's `sova_send` and the Overseer's `sova_send` are refused before anything is sent or
  counted, as for a verb playbook's run (§app.project-overseer/coding-mode), so neither can answer
  it. Once the
  operator answers yes, that is the change request (§chat.alignment/when): the session aligns on the
  work as any chat does. An answer that changes the brief is recorded as the decision, and the work
  follows it.
- **With it**, the session starts as before: in the mode as named (align off if `minor_modes` leave
  it out), its first prompt the brief, with no extra question.
- The start's result says which: "… It first asks the operator to confirm the brief." or "… Started
  as already agreed."
- **Unchanged:** a verb playbook's run (§app.project-runtime/onboard, §app.project-runtime/deploy-playbook) opens its
  full alignment straight away; a build a gap's statechart starts by itself
  (§app.project-overseer/drive) and the operator's own Start Coding Session and New Coding Session
  get no such note; align stays on by default for new chats.

## §app.project-overseer/coding-worktrees — Each coding session in its own worktree

- **Always, in a Git project.** Every coding session the project starts (the overseer's
  `sova_create_session`, or the operator's Start Coding Session or New Coding Session) runs in a new
  git worktree on a
  new branch, cut from the commit the project root's checkout has checked out (`HEAD`), whose
  branch is the one it merges back into. The project root's checkout is never switched, and the
  session's cwd is the worktree (or, for a folder inside the root, the same folder inside the
  worktree). The one exception is a session started with `worktree: "later"`
  (§app.project-overseer/new-coding-session): it starts in the project root, and its worktree is
  the one it makes itself (**Adopted later**, below).
- **A Project verbs run.** The coding session the Project verbs playbook runs in
  (§app.project-runtime/onboard) is listed with the others, by who really started it ("Started by
  the overseer" or "Started by you"), and labelled "Project verbs playbook run".
- **Told to commit.** Such a session's first prompt ends with a paragraph Sova adds: "You work in
  your own git worktree on the branch {branch}. Commit your work on this branch before you end
  your turn: uncommitted changes can't be merged. Before you end your turn, also merge {target}
  into your branch and resolve any conflicts." A session started with no prompt (New Coding
  Session, §app.project-overseer/new-coding-session) gets the same paragraph as a note before
  anything is sent: a `sova-coding-worktree` message in its transcript, shown in the chat and part
  of its model's context from the first message the operator sends. A session run in the project
  root (no worktree) gets no such paragraph. A `worktree: "later"` session gets the same note when
  its worktree is adopted, naming the adopted branch and target, once: at once between turns, else
  when its running turn ends. A session another writer holds (open in a terminal) gets none, since
  Sova never writes into a file another process is writing.
- **Names.** Branch `sova/<name>`, worktree `<parent of the repo's top level>/.worktrees/<repo
  folder name>-<name>`, outside the project root, as the `worktree` tool places its own
  (§chat.worktrees/tool). `<name>` is a slug of the session's title (the item's title, which names
  the gap, for one a gap's statechart starts by itself: `sova/build-gap-<name>-<6 hex>`; else the
  call's `title`, else the first prompt's first words, else `coding` when there's neither: New
  Coding Session; lower case, letters, digits and hyphens, at
  most 40 characters) and 6 random hex digits (`sova/payroll-export-3f9a1c`), so two hosts sharing
  the client repo never pick the same branch. The `sova/` prefix tells Sova's branches from the
  owner's. A `worktree: "later"` session's branch and worktree are the ones its own `worktree` tool
  call named (`feat/<name>` at `<parent>/.worktrees/<repo>-<name>`, or the path the call gave),
  taken as they are, never renamed and never `sova/…`.
- **Adopted later.** A `worktree: "later"` session's row adopts the first worktree that session
  itself creates with its `worktree` tool (the session's tracked set, §chat.worktrees/tool: made by
  this session, not attached; active or already merged, never dropped) in the project's repository
  (the same git common directory as the project root). It is checked at the end of each of the
  session's turns, and on each branch read of the project page (**Read in two steps**), so a session
  run in a terminal is
  adopted too. The row records the tool's branch and path as named, its `base` as the tool's base,
  and its `target` as the tool's base branch, or, when the tool recorded none, the branch the
  project root has checked out then. From then on the row is a worktree row like any other: its
  branch in mono, Merge Branch and Remove Worktree, merged read from git. A row adopts once and
  holds one worktree: a later worktree, an attached one or one in another repository is never
  adopted, and the session dropping its worktree after adoption changes nothing on the row. Until
  it adopts, the row reads "In the project root until it makes a worktree.", offers neither
  gesture, and Merge Branch or Remove Worktree asked of it are refused with "It runs in the project
  root until it makes a worktree."
- **Where it can't.** A project root that isn't inside a Git work tree, a repository with no commit
  yet, or a root checkout on a detached `HEAD` runs the session in the project root, as before.
  The page says why above the list ("Coding sessions run in the project root: it isn't a Git
  repository." / "…: the repository has no commits yet." / "…: its checkout is on a detached
  HEAD."), and so does each such session's row ("In the project root: …"). A worktree that
  can't be made in a Git project (git refuses) starts no session: "No session was started: its
  worktree could not be made ({git's first line}).".
- **Recorded with the session.** The coding session's statechart (kind `coding` or
  `operator-coding`,
  §app.project-overseer/statecharts; its gap and the decisions it builds when it has them) carries
  `worktree: {branch, base, target, path}` (`base` the commit it was
  cut from, `target` the branch it merges into) and its later `merged: {at, commit}` (the last
  Merge Branch: history, not the branch's state) or `removed: at`, or `inRoot` (the reason it runs
  in the root). The session's own file records it too, from the start: a session Sova cuts a
  worktree for is made with its `worktrees` entry (§chat.worktrees/entry) already in its file,
  written as the file is made, before its runtime opens it, tracking that worktree as the
  session's own (`created`, active, its path, branch, base and its target as the base branch), as
  the session's own `worktree` tool records one it makes. So the session's readiness reads it
  (§chat.worktrees/readiness), the branch can reach Ready to land and show Land on the Sessions tab
  (§app.project-overseer/sessions-list), the chat's own Worktrees control shows it, its tool keeps
  it in the set it writes next, posts its merge card when it lands, and worktree retirement covers
  its folder (§chat.worktrees/retirement), as for any worktree the tool made. A session in the
  project root or started with `worktree: "later"` gets no such entry from Sova. The Merge Queue tab's
  Ready to land list lists these `sova/…` branches like any other (§app.merge-queue/view). A
  session made before Sova wrote this entry has none, so its branch never reads Ready to land on the
  Sessions tab while the queue's list, which reads git, can still show it: the Sessions tab can
  show fewer ready branches than the queue.
  A worktree folder deleted by hand shows as missing ("Worktree folder missing");
  its branch can still be merged. The tool result and the Start Coding Session and New Coding
  Session answers name the branch and the path.
  `path` is this host's, like the row's session path: on a host where it doesn't exist the row
  shows the branch only, and no gesture acts on it ("On another host: its worktree is there.").
  Each row records a title when its session starts (the title given, else the first prompt's
  first line; New Coding Session records none); the list shows a title given on this host first
  (a rename), else that one, else the session's own (its first message), else "Untitled coding
  session". A row
  whose session is not on this host is on another host, whatever its worktree path: it shows that
  title, not as a link, and "On another host: its worktree is there.", never "Worktree folder
  missing".
- **At most 200, never a live one.** A project keeps one ordered list of every session it or its
  gaps started, gathering and coding, at most 200. Past 200, the oldest *settled* one is retired
  from it: a gathering session closed or done whose wrap-up has ended (done or skipped; a failed one
  may still be retried), or a coding session merged or removed with no turn running, or retired. A
  live one (a coding session working, a gathering session open or needing you) is never retired, so
  the list is longer than 200 only while more than 200 are live, and trims back as they
  settle. A retired session is no longer organizational (§app.organizations/org-sessions); its
  transcript and its cost stay.
- **The project page lists them** on its Sessions tab, the coding sessions the project started
  (the overseer's and the operator's), archived ones left out unless one still runs or a blocker in it
  waits on you, grouped by what needs you first, each row with its branches,
  its landing state in words and its **⋯** menu (§app.project-overseer/sessions-list). "Sessions
  the overseer started" (the gathering sessions and offers, while placed) is on the Requirements
  tab. Copy: §design.copy-deck/project-coding.
- **Read in two steps.** The page reads the list first and each row's branch facts after, so the
  rows never wait on git. `GET /api/projects/:pid/overseer` runs no git at all: it answers the
  overseer's own state (exists, busy, unread, paused, settings, usage) and `coding`, each coding
  session as the project records it (title, who started it, working or idle and its workers, age,
  the branch and target it recorded, `inRoot`, `later`, the recorded merge and removal times, and
  `archived` on one that is archived), with none of git's facts. It, and every answer of its routes that carries the same state, takes the
  label pairs the session list reads (`labels=`, as the session routes take them,
  §app.extensions/list-top-filter): each record then has `labels`, the named labels this computer
  holds for that session; a request naming none, or naming them wrongly, gets the answer as before. `GET /api/projects/:pid/overseer/worktrees` answers `{available, reason?,
  sessions}`: whether the root can have worktrees and every row with git's facts (worktree folder,
  state, merged, ahead, uncommitted, branch gone, new commits since a merge). It adopts `later`
  worktrees one at a time, reads the worktrees side by side (at most 5 git reads at once, the
  repository's root read once per request), then hands each reading to the build's statechart and
  the session list's merged answer one at a time. The build's statechart always holds the newest
  reading (so a merged build still retires after a click or a restart), but a reading is recorded
  in the build's history ("Git was checked for the branch.") only when it changes that build's git
  state: its folder (there, missing or removed), its branch's state (no commits, not merged, merged,
  new commits since a merge, gone), its commits ahead, its uncommitted changes, or git's error. A
  reading git failed at in part tells the statechart what git did say; the rest stays as it last heard,
  never "no commits" for want of a count.
  Refreshing the page, or the Agents board, again and again with nothing changed in git adds no
  history entry; entries already recorded stay as they are. The page merges the two by session. Before the
  first rows answer, it lists the project's coding sessions the browser already holds from the
  session list, so the rows show with the page. A row shows its branch as recorded until its
  branch facts arrive. Until then a row with a recorded branch, not removed, has its **⋯** menu
  with Merge Branch and Remove Worktree… both disabled, "Reading its branch": no branch gesture
  acts on a state the page hasn't read. Its landing words and Land come from the session list's own
  reading of its branches, so they don't wait on this read; a row the session list has no branches
  for reads "Reading its branch". Once they arrive the menu is as the list says
  (§app.project-overseer/sessions-list). Merge Branch and
  Remove Worktree
  answer the branch read's shape, and the page reads the overseer's state again after either.
  A refresh (either read again, or any chat changing) updates the rows in place, each matched by
  its session, and never rebuilds the list: an open **⋯** menu stays open and the page keeps its
  scroll position and keyboard focus, while a row's text, chips and menu entries still change as
  they arrive, and a menu entry acts on what its row shows when it is chosen.
- **Merge Branch** is the operator's gesture; the overseer has no tool for it, and it passes only on
  the user's own click in Sova's page or a proven click from another of their computers
  (§app.access/your-click): a script, a chat's shell or an in-process call is refused 403. It merges
  `sova/<name>` into `target` in the project root's checkout, which must have `target` checked
  out, no tracked changes and no merge, rebase or cherry-pick in progress: a fast-forward when
  possible, else a merge commit ("Merge sova/<name>: <title>"). A conflict is aborted and reported,
  changing nothing. It is refused while the session is working or has workers running, while the
  worktree has uncommitted changes (they would be left out of the merge), and when the branch has
  no commits beyond `target`; the menu doesn't offer it on a branch that only took in `target`,
  that target since deleted or renamed included. After it
  the row says "Merged into <target>" with the time, and the
  merge is a reason for the overseer to look (§app.project-overseer/watch-loop), so it learns the
  branch reached `target` without being told.
- **Land, once the project's merge queue is set up and on** (§app.merge-queue/served). Merge Branch then leaves
  the ⋯ menu, and **Land** sits on the row while exactly one of its branches reads Ready to land,
  asked first (§app.project-overseer/sessions-list): it approves the branch at the head the row
  showed in the project's merge queue (§app.merge-queue/approve) instead of merging it in the
  project root; once it has an entry the row reads its queue state in words in Land's place (In
  line, Checking, or Stuck in the queue and why, back with its chat included,
  §app.merge-queue/standing-approval); the row offers no re-land item and no send-back. Out of
  tries, and an entry that no longer stands (removed, already in the target, or its branch or folder
  gone), read Land as for any branch once ready again. Remove from Queue isn't in this menu. The queue's refusals are shown under the row as Merge
  Branch's are. A project whose queue isn't set up keeps Merge Branch as above, and its Merge Queue
  tab shows the note "No merge queue settings are set up for this project" with Set Up with a Chat
  (§app.merge-queue/setup). A project whose queue is switched off (§app.merge-queue/switch) keeps
  Merge Branch in a branch's ⋯ menu the same way, with no Land, and switching it back on brings Land
  back on the next read. A project whose definition doesn't parse
  counts as set up: its rows show Land, so a branch that fixes the file can get in.
- **Merged is read from git.** Whether a row's branch is merged is decided from git on every branch
  read of the page, by the worktrees extension's own probe (§chat.worktrees/tool): merged when the
  branch has commits of its own and none that `target` lacks. Commits fast-forwarded in from its
  workers' branches are its own: not merged before they land, merged after. A branch that only took in
  `target` has none, a worker's branch having landed by itself or not: it reads "No commits yet" here,
  in the Pipeline and to the overseer, and isn't finished in the session list, for as long as git's
  history of the branch shows it (about 30 days, §chat.worktrees/merged-state). A branch git
  couldn't read or count isn't said to have none: the page reads "Git can't read its branch" and the
  overseer is told "its commits not counted, git could not be read: {error}". The page keeps
  nothing of a git that was killed or timed out: its next look asks again. A failure git itself reports is
  asked again once a ref moves, or after 30 seconds. With `target` deleted or renamed a branch keeps its own word, "No
  commits yet" or its commits ahead, and one that had landed reads its commits ahead. The recorded merge decides only
  when the branch no longer exists (deleted with its worktree, or by hand) or the repository can't be read at
  all, never when git was killed or failed at a part of it: the branch may hold new commits. A branch
  Remove Worktree deleted counts as merged then, unless git last read it with no commits of its own. So
  a branch merged once that gains commits (the session was sent more work) is not merged: its row
  offers Merge Branch again and says "{n} new commits since the last merge into <target>" with the
  last merge's time; merging it again brings back "Merged into <target>". A merge
  refused for the worktree or the branch (uncommitted changes, a conflict, nothing to merge, a
  branch gone, git's own failure) is also a reason for the overseer to look
  (§app.project-overseer/watch-loop), so it can tell the session to commit or fix it; a refusal
  about the project root's own checkout, or a busy session, is the operator's and is not.
- **Remove Worktree** removes the worktree folder (git's own `worktree remove`) and deletes the
  branch only when it is merged, through Sova's one removal step (§chat.worktrees/cleanup). Merged here
  is git's ancestry alone, not the row's word: the branch's tip has moved past its base and is in
  `target`. So a branch that reads "No commits yet" because it only took in `target` is deleted too, and
  no work goes with it; when git can't say, the branch stays. The branch and the
  folder's own history are read before anything goes. A branch that stays is read again once the folder is
  gone; one that was deleted was all in `target`, so its history, kept from just before, settles it: it held
  nothing if it only ever took `target` in, else its work landed. So an empty branch whose history had expired
  is recorded as merged when Remove Worktree deletes it. Removing the worktree of a gap's build that did nothing also frees the
  gap for its next build (§app.project-overseer/gaps), which Sova may queue by itself. Before its
  running copy is torn down, it runs the keep rule every removal runs (§chat.worktrees/leftovers), whoever sets it off (the page's button, or the build's
  remove-worktree effect, the Project Overseer's included): a worktree holding uncommitted or
  untracked files, ignored files that can't be rebuilt or a nested repository stays, as does one
  whose files can't be read. Unlike retirement it lets none of what a test copy left go, nor any spec
  draft, proved or not (§chat.worktrees/leftovers). Nothing is torn down or removed, and the refusal gives the reason
  (uncommitted files only, in today's words, otherwise "{reason} Nothing was removed."). On the
  project page the Remove confirmation asks first (`POST /api/projects/:pid/overseer/worktrees/remove
  {sessionId, dryRun: true}` answers the reason and the listing): a held worktree shows its reason
  in place of the "folder goes away" sentence, and, when what it holds is the reason, offers `Remove
  Anyway` with its listing and buttons (§chat.worktrees/leftovers). Confirming (the same route with `{sessionId,
  digest}`, your own click only; both together is a 400) re-reads the worktree and removes it with one `--force` only when the listing is
  unchanged and every other check still passes, tearing its running copy down only then; otherwise
  nothing is deleted: "Changed since the list, nothing was deleted: {reason}". A worktree cut for a
  session that then fails to start is removed the same way, so it stays if it holds anything. The
  branch rule is unchanged; an
  unmerged branch keeps its commits, and Merge Branch stays on its row. It is refused while the
  session is working or has workers running. When the worktree has a running copy of the project
  (an instance, §app.project-services/instances), Remove Worktree first tears that copy down
  (§app.project-services/teardown, as the operator), which also ends its share links; if the
  teardown
  fails, nothing is removed and the refusal says why ("Its running copy could not be torn down:
  …"). Merge Branch never touches the copy: it keeps running, with its links, until it is stopped or
  torn down, or its worktree is removed. Merge Branch also reloads the main copy's onMerge services
  at once (§app.project-services/on-merge). On a missing folder it only clears git's record of
  it (and deletes a merged branch); the menu offers it there too, for a session on this computer, and its
  confirmation says the folder is already gone and what becomes of the branch. A folder moved elsewhere
  counts as missing too: uncommitted files in it aren't seen, and nothing deletes them. The
  session and its transcript stay; its row says "Worktree removed", and `sova_send` refuses it:
  "Its worktree was removed, so it has no folder to work in." A delete that stops part way is finished or
  held at the removal step, and never reported as nothing removed. **A finished worktree also retires by
  itself** (§chat.worktrees/retirement), though the session's cwd is inside it. Nothing records that on the
  row: it reads "Worktree folder missing", as for a folder deleted by hand, and `sova_send` isn't refused: a
  message to its session brings the worktree back, fresh from the project's target, as for any chat.
- A session started before this change keeps running where it was; nothing is moved.

## §app.project-overseer/sessions-list — The Sessions tab's list of coding sessions

The project page's Sessions tab (§app.organizations/project-page) lists the coding sessions the
project started (the overseer's and the operator's, §app.project-overseer/coding-worktrees) that
aren't archived, and an archived one only while something still runs in it or a blocker in it waits
on you (**Archived sessions**, below), under
the heading "Coding sessions", "Sorted by what needs you first." and what the quiet mark means,
with **New Coding Session** (primary) at its right, as one full-width list in groups, each with its
name and count beside it, in this order, an empty group left out; a session that isn't archived
lists in the first that holds of Needs you, Working, Ready to land, Landed and Old, else in Idle:

- **Needs you** ("{n} waiting on you"): by the sidebar's own Needs-you rule
  (§app.session-list/needs-you), so it matches the sidebar with no extension's filter on; its name and count in the home
  page's needs-you amber (warn), a subtle tint, never a filled band;
- **Working** ("{n} sessions"): its turn runs or its workers do;
- **Ready to land**: one of its branches is ready to land, in line, checking or stuck in the queue,
  or its chat marked it done and one named thing still holds it (Marked done · can't land yet, or
  Marked done · checking its docs, §chat.worktrees/marked-held);
  in a project the queue doesn't serve (not set up, or switched off) this group is **Done**: a
  branch its chat marked done (§chat.worktrees/ready-to-land), reading "Done", never "Ready to land",
  with no Land;
  its count says how many are each, each session counted once by its best ("1 ready · 1 stuck",
  "1 can't land yet"); within it, ready first, then checking, in line by place, stuck, held;
- **Idle** ("{n} sessions"): the rest;
- **Old** ("{n} idle for 7 days or more"): no activity for 7 days or more;
- **Landed** ("{n} sessions"): it has branches and every one landed (one git says never had a commit of its
  own hasn't, its folder missing or removed: its session lists in Idle or Old); closed when the page opens,
  as one line "Latest: {title} · landed {time}, and {n} more" with **Show Landed**, which opens it
  (the chevron beside its name closes it again); open, it lists the first 50, then **Show {n}
  More**.

**Archived sessions.** An archived session lists in no group, whatever its branches say, landed
ones included, with two exceptions: **Needs you** while a blocker in it waits on you (an open
dialog, a failed turn, a helper's error), the only things that bring an archived build back to
the sidebar's Needs you (§app.overseer/attention-digest), until it is handled or dismissed; and
**Working** while its turn runs or its workers do, until they stop. It leaves the tab the moment
you archive it, and Unarchive, or Undo on the toast, puts it back in its group. A group's count
counts only the rows it lists. A session whose branches all landed and that isn't archived still
lists in Landed. Archiving doesn't touch its branch: one with work to land stays on the project's
Merge Queue tab with Land (§app.merge-queue/view); in a project the queue doesn't serve, Unarchive
brings back the row and its Merge Branch. The chat itself is in the sidebar's Archive
(§app.session-list/regions-top-and-archive) and under Archived on the Agents board
(§app.insights/team-cards). Whether a session is archived comes from the session list where it holds
the session, else from the project's own read (§app.project-overseer/coding-worktrees, **Read in two
steps**), so an archived session never shows for a moment while the session list is still loading.

Within a group the last active comes first. A row's facts come from the project's two reads
(§app.project-overseer/coding-worktrees, **Read in two steps**) joined, by session, with the
session list the page already holds (`lastActiveAt`, its signals, its open alignments, each branch
it tracks with its readiness and queue state) and the merge queue's view (place in line, when it
landed). A worktree the server cut is tracked by its chat from the start
(§app.project-overseer/coding-worktrees), so it can read Ready to land. The recorded branch, with
git's facts and the queue's word, stands in only where the chat tracks no worktree for it (on
another host, before its first read, or started before Sova wrote it), and then lists first;
it is never Ready to land and shows no Land. A row changes group only when a fresh read changes what
places it; the refresh rule holds as before (an open **⋯** menu stays open, scroll and focus are
kept).

**A row.** It is the Agents board's row (§app.insights/team-cards), one shared row. The title is a
plain bold link to its session (on this host; never underlined, the row tinting on hover; a
remote row's title is plain text), with the board's title glyph before it in the title line
(§app.insights/team-cards, **Title glyph**: the session's context arc and its open questions'
number, the open view's live fill winning over the list's reading; an empty slot with neither,
and on a Landed row). After the title, said only to a screen reader, its state word: the board's
word for it, except that in Ready to land (**Done** in a project the queue doesn't serve), Old and
Landed, and wherever this tab groups the session differently from the board, it is this tab's
group name. On it:

- under the title, on a Needs you row the reason it needs you, in one line, as the board words it;
  on any other row, a Landed one included, its one-line summary (the session list's summary line;
  "No summary yet" when it has none; none while Settings' Summary line is off,
  §app.settings-dialog/general, as on the board); then a third line, as the board's where line but without the
  project's own name: "Started by the overseer" only when the overseer started it, or "Project verbs
  playbook run" for one; a row run in the project root says "In the project root: {reason}"; under
  it, as on the board, the labels line of a session carrying a label an extension shows on rows
  (§app.extensions/shown-labels);
- its age, by the board's rule (§app.insights/session-token-rate): while it has written in the
  last 5 minutes, the live dot and its tokens a minute ("1.3k tok/min"); otherwise "active {time}"
  (its last activity, not its start), under it "started today" or "{n}d old · {date}"; a finished
  (Landed) row says "started {date}" over "{n}d old", or "started today" alone; a session idle 7
  days or more, not landed, carries the quiet mark, titled "No activity for 7 days or more"; under
  them, on a row that has spent anything, "{$x} spent", as the board's (read once a minute);
- its branches on the right, in mono, each named once, the whole name as its `title`: a single
  branch reads its landing words, then its name; with several, those on their way in or landed
  read "{words} · {branch}" first, then the rest by name alone (with none on its way, the first
  says its own state, so the row always has words). Up to 3, then "+{n} more" (**Show fewer** once
  opened); "No branch" when it has none, and nothing on a row that draws the labels line
  (§app.extensions/shown-labels), reduced rows included; a Ready to land branch has a small green dot before its
  name and its words in green, the Worktrees Ready chip's (success);
- a Ready to land branch's name opens its summary in a popover
  (§app.project-overseer/ready-branch-popover);
- the landing words: "Ready to land" (with, under it, its chat's failing check reading as a caution
  where the queue runs the project's tests, "Caution: Chat's last test run failed at {sha7}: 1 failing
  file.", which Land's confirm repeats, §chat.worktrees/check-caution), "Marked done · can't land
  yet" (warn) with what holds it, or "Marked done · checking its docs" (info), never In progress for a
  marked branch, "In line · {nth}" (or "In line"), "Checking", "Stuck in the
  queue" with the queue's words for why ("Needs a fix: the last check failed"), "Landed {time}";
  otherwise the branch's own state in words: the merge queue's row words for it ("{n} files not
  committed", "No commits yet", "Conflicts with {target}"), or from git's facts "Uncommitted
  changes", "{n} commit(s) ahead", "Already in {target}" (git finds the branch's own commits in the target with no recorded merge, which is
  never Landed; one that only took in the target reads "No commits yet"), "Worktree removed", "Worktree folder missing", "Reading its branch" (not read yet), "Git can't read its branch" (git failed, or was killed, so its commits aren't known); never a bare "Not
  ready";
- **Land** (primary, small, named "Land {branch}") only while the session isn't working and exactly
  one of its branches reads Ready to land with the queue's Land, so it is plain which. It asks first
  with the Worktrees window's own confirm (§chat.composer/land-confirm), under the row: "Land
  {branch}?", "{n} commits go to the merge queue; {target} moves once checks pass.", **Not Yet** and
  **Land {n} Commits** (**Land 1 Commit**; **Land Branch** while the count isn't read); Not Yet queues nothing and gives focus back to Land; confirmed, the
  branch joins the merge queue at the commit the read saw, "Queued {branch} to land on {target}.";
- the info button, Session details ("Session details of “{title}”"), which opens that session's
  Session detail pane (§app/subagents-pane) on its Session tab beside the project page, as the
  board's does (§app.insights/team-cards, **Session details**): the page stays where it is, its own
  row's button closes it, another row's switches it, and leaving the page or the Sessions tab
  closes it;
- the board's **⋯** menu ("Actions for “{title}”", the same on both pages) with all its items
  (Session Details, Open Subagents, Rename…, Regenerate Title, Reset to Original Title, Move to
  Group…, Archive or Unarchive, Copy Path, then what extensions add), and after them, this tab's
  own: **Merge Branch** ("{branch} into {target}"; only for a project whose merge queue isn't set
  up) and **Remove Worktree…** (each disabled with its reason, and absent when the row doesn't
  offer it); the Remove confirmation opens under the row; Rename… renames in place, as on the
  board;
- no facts line under it, as on the board: no model, no workers count and no team chips (the
  session's workers and teams are in its Session details), no context ring and no count of open
  questions (the title glyph says both).

A session the page lists that isn't in this device's session list (run on another host, or not
listed yet) draws a reduced row: the glyph's empty slot, its title, its third line (and the labels
line: from the page's own row of that session on any computer, else from the labels this computer
holds for it, read with the project's state; a session on another computer the page holds no row
of has none), its age, its
branches with Land, and a ⋯ holding only this tab's own items (none when it offers neither); no
summary, spend, Session details or session actions.

With none to list (no coding session yet, or every one archived and out of the list): "No coding
sessions yet. Yours and the overseer's are listed here." The
list takes the board's widths and steps (§app.insights/team-cards, **Wide and narrow**): from
1200px of list the group's name beside its card, above it below that; from 720px Activity 116px,
Branch clamp(148px, a sixth of the list, 280px) and the actions 160px; under 720px (a phone, or
Session details open beside the page) a row stacks, the glyph before its title, with Land and ⋯
kept in reach and ⋯ → Session Details standing in for the hidden info button. Copy:
§design.copy-deck/project-sessions.

**Shared with the Agents board.** The group (name and count beside its card, above it on a narrow
list, the folded Landed with its own paging), one row (the title glyph and title, the reason or
summary, the third line, the activity cell with its spend, branches, actions), the
branch lines with their words and the Ready branch popover, Land with its confirm, Session
details, rename, the ⋯ menu and the widths are one set of parts that this tab and the Agents
board (§app.insights/team-cards) are both built from, so a change to either's look, wording or
groups lands on both. What stays this tab's own: its heading with **New Coding Session**, its
grouping (the sidebar's Needs-you rule, archived sessions left out, its branches read from the
project and its queue), its
⋯ items Merge Branch and Remove Worktree…, its third line without the project's name, a Land
refusal among the row's own errors, and the reduced row. What stays the board's own: its search,
chips, totals and its own Needs-you rule.

## §app.project-overseer/ready-branch-popover — A ready branch's summary from the Sessions tab

On the Sessions tab (§app.project-overseer/sessions-list), and on an Agents board row
(§app.insights/team-cards), which draws its branches with the same parts, a branch that reads Ready to land (so only
in a project whose merge queue is set up and on, §app.merge-queue/served), whose
chat tracks it (its `worktrees` entry, §chat.worktrees/entry) and whose folder is there, has its
name as a button, with a chevron after it; a ready branch the chat doesn't track keeps its green dot and words, its name plain
text. A click or tap opens a popover under the name (above it when only that side has room); at
phone width it is a bottom sheet over a dimmed page. It holds the Worktrees window's own row for
that branch (§chat.composer/worktrees-control: the same component, not a copy): its **Ready** chip,
commits ahead, lines added and removed and when it last changed, its place line, its summary
bullets (§app.merge-queue/branch-summary), **Review Changes**, which opens the changes viewer over
it (§chat.changes/viewer; Escape then closes only the viewer), and **Land** with its menu, which asks
first with the window's own confirm (§chat.composer/land-confirm) and, confirmed, queues the branch
as the row's Land does.

It closes only on Escape, its ×, the name again or a press outside it, and gives focus back to the
name; nothing pressed inside it closes it. It stays open through every refresh of the tab or the board, the same popover, so an open confirm or
menu in it is kept. After a confirmed Land it stays open and shows what became of the branch ("Queued ·
2nd", with Remove from Queue), as the window's row does; while it is open its name stays the
button whatever the branch becomes, and once closed a branch that no longer reads Ready to land has
a plain name again. A branch in any other state has no popover: its name does nothing new.

## §app.project-overseer/previews — Showing a coding session's app to a stakeholder

- **What they are for.** A preview link (§mesh.public/preview) shows one of the project's coding
  sessions' running apps to a stakeholder, the whole site at its own public address, until it is
  deleted or expires. The prompt has a **Previews** section, and the two tools' descriptions
  say the same: what previews are for, that a link reaches anyone who has it, to make one only
  for a stakeholder who should see the app now, to check it answers, that the overseer sees a
  preview's link and may give it to the operator in a reply when they ask for it, that a preview
  reaches a person with `sova_send_to_person` and its `preview` id (they get their own link to it,
  §app.outreach/links) or through the operator, and to delete it once it has served its purpose, which is for good (every link
  sent from it stops working with it, and nothing brings one back). If the app went down, whoever runs it (the coding session, prompted with
  `sova_send`) starts it again: Sova never starts an app for a preview. A running copy's link is the
  one exception: the operator may Start its stopped copy from the Previews card
  (§mesh.public/preview-card); a visit never starts anything.
- **See.** `sova_previews` (read, any level) lists the project's previews, active ones first:
  each one's id, its link (the URL, or "no link kept (shown only when it was made)", then "send it
  by its id"), what it serves ("port {n}", or "folder {path}" relative to its
  worktree), its coding session and branch, its purpose, who made it (you or the operator), its
  expiry and its state ("active, app is running", "active, nothing on port {n}", "active, not
  serving the folder", "turned off", "expired"). `sova_project` lists the active ones under
  "Previews" the same way.
- **Make.** `sova_preview {op: "start", session, port | folder, purpose, days?}`. `session` is one
  of the project's coding sessions with a worktree on this host (addressed as the other tools
  address one). `folder` is a folder inside that worktree (relative to it, or absolute), served by
  Sova (§mesh.public/preview-serve). `port` is one the session already serves: the process
  listening on it must run from inside that session's worktree (its working folder, read from
  the system); nothing listening, a process elsewhere, or a host where Sova can't tell which
  process listens is refused, naming why, and so is a port of Sova's own. `purpose` (required, one
  line, at most 200 characters) says what it shows and to whom. `days` is 1 to 30, default 1.
  Every preview rule holds (§mesh.public/preview): loopback only, never Sova's own ports, a
  preview address or Cloudflare Free needed, Free's cap of 6 (§mesh.public/preview-tunnels), and
  none while sharing is off (`sharing-off`, §mesh.public/sharing-off). The link is kept (§mesh.public/preview); the result names the preview
  by its id and carries its link.
- **Guarded as the people-facing act it is.** A start is the project statechart's `preview/start` act: power `share` (§app.project-overseer/autonomy-levels), held (§app.project-overseer/holds). In a turn the operator
  started it goes ahead at once; in a run the operator did not start it needs `share` On and no brake, then waits in the hold ("A preview link: {purpose}"), cancellable from Needs you and the Pipeline, and goes ahead when the hold ends. The session, target and port
  rules are checked at the call (a refusal is logged and holds nothing) and again when it goes
  ahead: a listener that moved or a folder that went away drops it with the reason. It counts
  against no allowance. The act's payload and its effect's result carry no link, so the
  transition log never does.
- **A running copy, shared.** A link can also show one of the project's running copies, an endpoint
  its definition declares for sharing (§app.project-services/share): `sova_project_verbs {verb:
  "share", instance, endpoint, days?}`. Once the services engine's own checks pass it is the project
  statechart's `services/share` act, guarded as `preview/start` is: power `share`, people-facing, held ("A preview link: {endpoint} of a running copy ({branch})"), refused while the
  project is archived, counted against no allowance; its effect mints the link once it goes ahead,
  checked again then, and its payload and result carry the link's id, never the link. The tool's
  result names the link by its id, endpoint, expiry, state and URL (§app.project-services/share).
  `sova_previews` lists these links too, each with its id, endpoint, the copy's branch ("main" for
  the main checkout), its expiry, its state and its URL. `revoke {link | instance}` takes them away at any level
  and in any run, never held. Who gets the link: the overseer may give it to the operator in a
  reply; in an organization's project it may also send it to a roster person with
  `sova_send_to_person` and its `preview` id (they get their own link to it). The prompt's Previews section
  and the tool descriptions say so.
- **Seeing and stopping what runs.** The prompt also says how to see and stop any running copy of
  the project at will: `sova_project_verbs status` lists every copy (main and each worktree's) with
  its state, and `down` stops one at any time (always allowed), never held; a copy with an active share link
  stops on the operator's word, in a turn they started (its data and links are kept: the links work
  again once it is up), and answers `needs-confirm` in any other run (§app.project-services/share),
  so the prompt says to ask the operator, or to revoke its links first (`revoke {instance}`), then
  stop it (§app.overseer/copies).
- **Delete.** `sova_preview {op: "off", id}` deletes one of this project's previews at once and for
  good, at any level and in any run, never held and never waiting for a review: it only takes
  something away. It is the card's Delete (`POST /api/previews/<id>/off`); its result says
  "Deleted {id}: its link answers "no longer active" for good.", and it is logged in the
  overseer's activity as "Deleted a preview link" (with its purpose).
- **One shape for what comes next.** Both tools put each preview in their result's `details` in one
  fixed shape, `PreviewHandoff` (`shared/preview-links.ts`): `{v: 1, id, linkKept, purpose,
  expiresAt, projectId, sessionId, branch, target, state, running, createdBy, url}`: `url` is the
  preview's own kept link, null when none is kept, never a person's own link to it; `linkKept` says
  whether one is kept (any active preview can still be sent by its id); `purpose`, `sessionId` and `branch` null
  when unknown, `target` `{kind: "port", port}` or `{kind: "static", folder}`, `running` null
  unless it is active; `sova_previews` as `{v: 1, previews}`, a start as `{v: 1, preview}`, a held
  start as `{v: 1, held}`. `sova_send_to_person` takes that `id` as its `preview` and gives the
  person their own link to it, made on the server (§app.outreach/links).
- **Matched by its worktree.** A preview with no recorded coding session (one made before this,
  or the operator's by port) is matched whenever it is read: the process listening on its port,
  when its working folder is inside one of the project's coding sessions' worktrees, names that
  session and its branch. Nothing is written: its records stay as they are.
- **The link is a secret the overseers may hand to the operator.** A kept link is in the operator's
  `/api/previews` answers (main listener only), on the project page, and in the overseers' tool
  results: this project overseer's `sova_previews`, `sova_project`, `sova_preview` and
  `sova_project_verbs` (its own project's links only), and the global Overseer's
  `sova_project_verbs` and `sova_public_links` (every project's, §app.overseer/tools). Either may
  give it to the operator in a reply. Its conversation is part of its session file, which the org's
  workspace repo commits, so a link it repeats stays in the org's workspace history, readable there
  until the link expires or is deleted; the operator accepted that. A person's own link to a
  preview (§app.outreach/links) is never in any model's tool result: any kept link other than its
  own project's that one of a project overseer's tool results or errors holds (another project's, a
  person's own; in a transcript or a file it reads) shows "[preview link]" in its place. A coding session never sees a
  preview's or a running copy's link: none of its tools' results carries one
  (§app.project-services/share). Nor is it in the session list
  (`SessionSummary`: a title or summary line that holds one shows "[preview link]" in its place,
  replaced before the text is cut, §app.session-list/content-rules),
  the org's gathering rows, the owner page, the share payloads (`/h/`, `/i/`, `/s/`, every shared
  copy of a chat), the Overseer's roundup (§app.overseer/roundup), the transition log, the
  overseer's activity log or the server's own logs. An owner update, or a
  gathering's `public_title`, `question`, `goal` or `why`, that holds a kept link is refused: "A
  preview link goes to people through the operator, never in {what}."; a note to a person that holds
  one is refused too (§app.outreach/channels).

## §app.project-overseer/files — Files people sent, into a coding session

- **Asking for a file.** Its prompt says (while placed): people can send it files — start a
  gathering with `files: true` and say in its goal what is needed and what a good file looks like
  (for example a JSON export newer than a date, with given fields); then list them with
  `sova_files` and copy one into a coding session's worktree. The `files` and `goal` parameter
  descriptions say the same. In every project the prompt names `sova_files`.
- **`sova_files {op, id?, session?}`** (§app/file-intake):
  - `list` (a read): the project's files not deleted, newest first, each as `- {id} · {name} ·
    from {person} · in "{gathering title}" · {time} · {size} · {kind} · Received|Confirmed`, plus
    " · not on this host" when its bytes aren't here; none: "No files yet. People send them in a
    gathering session with files on."
  - `copy {id, session}`: into that coding session's worktree as `incoming/<name>`, a name taken
    becoming `name (2).ext`, …; it answers the path it wrote. The session is one the project
    started (`sova_list_sessions`), addressed as everywhere else, and must have its own worktree on
    this host ("That coding session has no worktree of its own on this host: copy into one that
    does."). Refused when `incoming` is a link or resolves outside the worktree, when the target
    is under Sova's own state or sessions folders or in a chat home outside its `shared/`
    (§app.chat-homes/sole-writer), or where that session's sandbox would refuse
    the write (its reason). It adds `/incoming/` to the repository's `info/exclude` once, so the
    copy never counts as an uncommitted change (Merge Branch and Remove Worktree stay possible). In
    a turn the operator did not start it needs the power `codingPrompt` On with no brake (else the
    power's sentence, or the brake's); it is never held (it reaches no person).
  - `delete {id}`: only in a turn the operator started ("Deleting a file is the operator's: ask
    with sova_card."); writes the `deleted` line and removes the bytes.
  Every copy and delete is logged in its activity like any act.

## §app.project-overseer/watch-loop — Looking when something changes

- A gathering session reaching its goal or closing, a referral, a coding session it started
  finishing a turn ('The coding session "{title}" finished its turn.', or "…stopped with an
  error."), a coding session its gap's statechart started that was never prompted because its mode could
  not be set ('The coding session "{title}" started, but its mode could not be set, so its first
  prompt was not sent.'), a gathering session it started handing the baton to the operator (its
  model's `hand_to`, never the operator's own Take back or the message limit: 'The gathering session
  "{title}" handed a question to the operator (their words, as data): "{question}"'), Merge Branch
  refused on one of the project's coding sessions ('Merge Branch for "{title}" was refused:
  {reason}'), Merge Branch merging one of them ('The operator merged "{title}" ({branch}) into
  {target}.'), and the reconciler's conflicts, resolutions, drafts and promotions, and a gap waiting
  past its stall time in one phase (3 days; once per phase, §app.project-overseer/pipeline), are
  noted as reasons to look (its own acts, made by it while it runs, are not; the same event made by
  anyone else while it runs is). News of its statechart acting on its own is a reason only when it asks
  something of the overseer: decisions drafted that the statechart won't promote itself (its `promote` power is Off for
  the run's requester, or a brake holds), a conflict to route, a conflict resolved, a gathering someone wrote in closed; these wake
  it and count as any reason does, deduped the same way. News that asks nothing (a promotion the
  statechart made itself with `promote` On, the statechart moving or closing its own gathering nobody wrote in, any automatic act
  already finished) starts no look and uses none of the day's looks or the gap; the overseer sees it
  in its next look's feed. A gap reopened by
  a newer decision, or a gathering that ended with no decision, is a feed entry, not a reason; a
  stalled gap still is. Two reasons about different sessions or decisions are two reasons, even in
  the same words; the same one noted twice is one. A decision recorded while its gathering session
  is still open is not a reason: the session reaching its goal is. A coding session the operator
  started (Start Coding Session, New Coding Session) never is, and neither is an idea or a to-do the
  operator adds or changes: they are the operator's own list
  (§app.project-overseer/ideas-and-todos).
- Every 20 s, a project with reasons, watching on, not paused by an attach
  (§app.organizations/portability), not archived (§app.organizations/archive), an idle overseer, at least its gap since its last unattended
  look (10 minutes unless the project sets another, §app.project-overseer/limits) and under its
  looks per day gets one unattended run, which lists the reasons and asks it to re-read the project and act within what it may do on its own (the powers On, or nothing under a brake); while placed, the organization's look hint (infer gaps against
  the roster's decision areas) comes right after the ask to re-read the project, so the text reads
  as before. Held items whose time has come become reasons
  (§app.project-overseer/limits); a look refused for the looks per day is held until midnight. A
  look that stops, fails to start or is cut off by a restart puts the reasons it was given back in
  front of the queue, so none is lost. At most 50 reasons wait (the oldest go first), and a look
  lists the last 20.
- **Sooner for six reasons.** A gathering session reaching its goal, a gathering session it
  started handing the baton to the operator, a coding session it started finishing a turn, a
  refused Merge Branch, a merged one and a promotion the operator made start that run once the project's soon
  delay (60 s unless it sets another; Off: no sooner run) has passed since the first of them was
  noted, without waiting for the gap; everything else about the run
  (the daily limit, watching on, not paused, an idle overseer) still holds, and the run lists every
  reason waiting.
- **Look Now** on the overseer's own page (`POST …/overseer/run`, §app.project-overseer/page; once
  named Run Now) starts one now, skipping the reasons and the gap
  but not the looks per day, a busy overseer or an archived project (409 with why). The overseer's own
  page shows the last run and the reasons waiting (its status strip); the project page shows none of
  it, only Open Overseer and its state word (§app.organizations/project-page). The last run reads: running ("Last looked on its own {time}, running now, after
  {reasons}."), finished ("…, after {reasons}."), stopped and why ("…, stopped: {why}.": the stream
  guard's trip, the model's error, or "Stopped" for an abort), cut off by a restart ("…, cut off by
  a restart.": the server stopped during the run, recorded when it next starts) or skipped and why
  ("…, skipped: {why}."), then "{n} run(s) today." — one period at the end of each
  sentence, whatever the reason's own text ends with (`lastRunTail`, `src/lib/project-overseer-view.ts`).
  In "after {reasons}" each reason continues the sentence (its capitalised first word in lower
  case). "Waiting to look at:" then lists the waiting reasons as sentences, each ending in exactly
  one stop (`pendingLine`), never joined with commas under an added period.
- An unattended run's message never points it at the operator's to-dos or ideas: it lists the reasons and asks it to re-read the project and act within what it may do on its own (plus the look hint while placed).

## §app.project-overseer/gaps — Gaps against the roster

- A gap is a decision the project needs that nobody has made. It files each as an idea with id
  `§gap/<name>`, the tag `gap` (always added) and `area-<areaKey>` when known, and names in its text
  who should answer: the roster person whose decision areas cover it, else the project's main
  stakeholder, else the operator. With `gather` On it may start a gathering session with that person on its own.
- **Each gap it files is a statechart** (§app.project-overseer/statecharts), its item, with a stable id
  of its own (`g_` + 8 characters) that survives the idea's rename or move. The item follows the
  gap through its phases — not asked yet, asking, deciding (its decisions compared, in conflict,
  ready to promote), promoted, building, done — from what its own gathering sessions, decisions and
  coding sessions do, never from words: a gap may have any number of each. It is done when a
  coding session of it is merged and every promoted decision of it is built. A gap has at most one
  open build: starting another while one is open is refused, saying what that build needs: '§gap/x already has an
  open build ("{title}"): {why}; a decision promoted since is built after.' {why} says to wait for it, to merge
  it or to remove its worktree, or, once that is removed, what its session left and what settles it (every
  wording: §design.copy-deck/project-coding).
- **A build that came to nothing isn't open.** It holds its gap no longer once all of this is so: Remove
  Worktree removed its worktree, git clearly says its session left nothing its target lacks in any of the places
  looked at (below), no merge is recorded for it, and neither it nor its workers are running. Any of those
  places unread or unknown holds the gap, and a failed read never frees one; work left anywhere else can be
  missed (**Freed though something may be left**). The decisions such a build was to build count as not built by it, the gap waits
  for a build again, and the next one can start, by hand or by itself (§app.project-overseer/drive). It holds
  the gap again if work of its session turns up later, or while it works again.
- **What its session left** is looked for in all of these, and anything there that hasn't landed holds the gap:
  - its recorded branch (§chat.worktrees/merged-state);
  - every commit made in its worktree's folder, on whatever branch or on none, one reset away since included.
    A commit it only checked out there counts too, unless it was made before the build began or another chat's
    branch holds it;
  - its workers' branches and folders, as its chat and theirs record them, uncommitted files in a worker's own
    folder included. In the project's main checkout only a worker's commit on no branch counts, and a folder
    another chat records is that chat's unless this session's own records name it, or its worker's own chat
    can't be read;
  - any other branch, or checkout on no branch, touched since the build began, unless another chat or another
    build of the project records it, every commit on it was made in other builds' folders, or it is the branch
    of a release (§app.release/record);
  - a stash made since then on no branch, or on one, the target aside, that no other chat records.
- **When it is read.** The folder's history goes with the folder, so it is read just before the removal (from
  git's own copy when the folder was deleted by hand) and kept with the build. The rest is read once the folder
  is gone, by the project page again when a branch, a worktree, a stash or the session's file changes, and once
  more just before any next build of the gap starts: one started by hand, by the overseer, or one Sova held,
  when its hold ends. A checkout on no branch that moves on and a worker's uncommitted files change none of
  those, so the page can hear of them late; the read before a start asks everything again. That last read covers
  each build of the gap whose worktree was removed, a landed one's branch included. A start stopped there says
  "No session was started: its worktree could not be made (an earlier build of its gap may have left work:
  {what})."
- **Freed though something may be left.** Nothing looks at these, so a next build can start beside them:
  - what a worker's branch or folder held, when it was deleted before the read;
  - a worker's work in a folder only another chat records, which counts as that chat's;
  - uncommitted files in a worktree made by hand with `git worktree add`, when no chat records it;
  - uncommitted files in the build's own folder, when it was moved elsewhere before Remove Worktree (nothing
    deletes them);
  - anything else the session left when the build's own branch landed: that alone frees the gap.
- **Held though nothing may be left.** Recording the build's merge (§app.project-overseer/corrections) frees any
  of these:
  - a branch made by hand since the build began, by you or in a chat that doesn't record it, with commits that
    haven't landed: git doesn't say who made it. Landing or deleting it frees the gap too;
  - commits landed as a squash, and ones the session amended, rebased or reset away, even when a newer version
    landed;
  - when a worker ran in the project's main checkout, a commit made there since the build began on a branch
    deleted since, unless it landed as it was;
  - a build whose folder's history isn't whole: automatic cleanup took the folder and its history with it, or
    the folder was made again since. Removing the worktree isn't enough then;
  - a build whose worktree was removed before Sova kept a record of what its session left: it stays held, with
    no replacement queued, until its merge is recorded through the Project Overseer;
  - a removed build whose target was deleted or renamed, which the target's return settles as well;
  - a build whose removal git failed or was killed in the middle of, so that nothing says any more what its
    branch held. Where the branch is still there, a later good read can settle it instead;
  - every removed build that hasn't landed, while the project's main checkout is on no branch: the refusal
    says "Git couldn't be read", and putting that checkout back on a branch settles it.
- **A superseded decision, and dropping.** When a decision of
  the gap is superseded, the gap follows the decision that superseded it: its phase moves with the
  winner's (ready to promote, then waiting for a build once promoted). Dropping the idea
  (by the operator, or `sova_idea` status `dropped`) drops the item, and dropping the item sets the
  idea `dropped`; the idea's `done` stays list data. An idea the operator adds is never an item
  until the overseer files it: `sova_idea add` on a `§gap/…` idea already on the list files it as
  a gap, keeping its text ('Filed §gap/x as a gap (the idea was already on the list; its text is
  unchanged).'); a dropped one is refused until its status is set.

## §app.project-overseer/ideas-and-todos — The operator's items

- Ideas (the overseer's and the operator's, `POST …/overseer/ideas`) and to-dos use the Overseer's
  stores and shapes at the project's paths, so the same panels show them. The project page adds
  either from its list, its form opened by **+** on the list's heading (for ideas, also **+ Idea**
  on the Requirements tab's counts line): **Add Item** (a to-do) and **Add Idea** (a title; its id is
  `§idea/<the title's words>`, numbered when taken).
- **The operator's list, not the overseer's work queue.** An idea or a to-do the operator adds or
  changes is not a reason to look, and the overseer's prompt does not list the to-dos: it says
  they are the operator's own list, read with `sova_todos` (operator turns only) when the operator
  asks. It reads or acts on one of the operator's to-dos or ideas only when the operator asks it to
  in their own message. It never starts a coding session because an item exists: it starts one
  when the operator asks, or, on its own with `codingStart` On, to build on a gap's decisions promoted into the spec (§app.project-overseer/tools), which its statechart may also start on its own
  (§app.project-overseer/drive). The
  gaps it files itself (`§gap/…`) stay its own working list for gathering
  (§app.project-overseer/gaps).
- Each item offers **Send to person…** (`POST …/overseer/items/send`): a gathering session owned by
  the operator (one person, the operator, or an offer to several), with the public title and first
  question the operator writes (both required, 400 without them, and never taken from the item: they
  are shown to the person as written) and the item as its goal; its links show with Copy Link; and **Start coding session** (`…/items/code`): an ordinary session in the
  project, in its own worktree (§app.project-overseer/coding-worktrees) and this computer's default
  mode (§app.project-overseer/coding-mode), with the item as its first prompt. Either links the item to the session it started.
- The to-do field takes at most 200 characters (`TODO_TEXT_MAX`), the same limit the server
  enforces. A longer first prompt goes through New Coding Session and the composer
  (§app.project-overseer/new-coding-session).

## §app.project-overseer/new-coding-session — A coding session tied to no item

- **New Coding Session** (secondary, terminal icon) sits on the project page's "Coding sessions"
  heading, which is always shown, with "None yet. Yours and the overseer's are listed here." while
  the list is empty. It needs no overseer: it works before Start Overseer. It shows and works the
  moment the project page opens, before any of the page's reads answer, and stays usable while the
  coding sessions or the overseer can't be read.
- `POST /api/projects/:pid/overseer/coding` `{title?, model?, thinking?}` answers 201
  `{path, sessionId, worktree?, note?, modeNotSet?}` (404 for an unknown project). It starts the
  same kind of session Start Coding Session does: in its own worktree and branch
  (§app.project-overseer/coding-worktrees; `sova/coding-<hex>` with no title), which its session
  tracks from the start in its own `worktrees` entry, so the branch can read Ready to land
  (**Recorded with the session**), on the project's
  coding model and thinking, on this computer's default profile with no other profile picked, pinned
  (§app.project-overseer/coding-mode), recorded as an `operator-coding` row (listed under Coding
  sessions as "Started by you", in the sidebar's Builds and the Cost card, never counted by the
  overseer's caps). It links no to-do or idea.
- **Started before it is named: `worktree: "later"`.** The body may carry `worktree`, `"now"` (the
  default, everything above) or `"later"`; any other value is refused with 400 "worktree is "now"
  or "later"." and no session is started. `"later"` is for work not named yet, and is what New
  Session's Project tab sends (§app/new-session-dialog): the session starts in the project root
  with no worktree and no branch, and Sova names nothing for it (no `sova/coding-<hex>`; a `title`
  still names the row and the session, never a branch). It is the same `operator-coding` row, on
  the same coding settings, mode and pin. It gets no `sova-coding-worktree` note and no commit
  paragraph at start; the conversation names its worktree later, with the session's own
  `worktree` tool, and the project adopts it then (§app.project-overseer/coding-worktrees,
  **Adopted later**). The answer carries no `worktree`. A project card's New Chat on the overview
  sends exactly what the Project tab sends (§app.projects/home-cards). A request's Start Chat on the org's Requests tab
  starts the same session with `"later"` and the request's title (§app.project-assistant/request-chat). The project page's New Coding Session
  button, Start Coding Session and the overseers' starts never send it: they cut the worktree at
  create, as above. In a project root that can't have worktrees (§app.project-overseer/coding-worktrees,
  **Where it can't**) it starts there as any start would, with that reason.
- **In a folder of the project: `cwd`.** The body may also carry an absolute `cwd`, which New
  Session's folder tab sends for a folder in the project (§app.projects/folder-sessions): the project
  root, a folder inside it, or a folder inside one of its linked git worktrees, compared on
  canonical paths. The session starts in that folder (with `"later"`: there, never moved to the
  root). Anything else — a folder outside, a relative path, one that doesn't exist, a value that
  isn't a string — is refused with 400 "{cwd} is not a folder in {project}: give the project root,
  a folder inside it, or one inside its worktrees." and no session is started. Without it, the
  root, as above.
- **No first prompt.** Nothing is sent: the page toasts "Coding session started on sova/{name}."
  (in the root: "Coding session started in the project root.") and opens the session, where the
  operator writes the first message in the composer, with no length limit. A worktree session gets
  Sova's commit paragraph as a note first. Until that message, the session is untitled: its row
  reads "Untitled coding session", and, like any new empty session, only the tab that started it
  lists it; the row's link opens it from any tab. A body carrying `prompt` is refused with 400
  "This starts a session with no first prompt. To send one, start it from a to-do or idea
  (items/code)." and no session is started.
- A mode that can't be set leaves the session started and listed; the page stays and says, under
  the heading, "Started, but its mode could not be set. Set it from the chat's mode menu before you
  send." A refusal (a worktree git refuses, the session not created) says why under the heading,
  ending "No session was started."
- **Whose it is.** Once login reservations are set up on this Sova, the session belongs to whoever
  asked for it (this Sova's page, a linked computer, a chat's script), so it runs on their logins, and
  where that can't be recorded no session is started (§app.claude-logins/reserved-chats).
- **Not a reason to look.** The overseer is not woken; it sees the session when it next looks,
  through `sova_list_sessions`, labelled "started by the operator".
- **Never swept as an empty husk.** Clean Up's empty-husk sweep skips every session a project's
  statecharts record, so an empty coding session and its row stay until the operator archives it.

## §app.project-overseer/statecharts — The org statecharts: where every lifecycle lives

- **The statecharts are the state.** Every lifecycle and every link of an organization's work is a
  statechart session, and nothing else stores it: the org (its owner, and its owner's page link sent
  to them on WhatsApp, `owner/send-link`, §app.owner-page/send), each person (proposed,
  active, left, and a referral), each project (archived, its overseer, its main stakeholder, its
  owner updates, and every WhatsApp send to its people, `outreach/send`, §app.outreach/send), each gathering session (holder, hand-offs, offers and leases, the message
  budget, the reply running, the wrap-up), each decision, each conflict, each project's
  reconciler, each gap (§app.project-overseer/gaps), and each coding session with its worktree and
  branch; and, host-local, this host's hold on the org (attach and commits), each project's
  watch loop (looks, allowances, held items, the pause) and each project's software registry
  (`runtime/<p>`, §app.project-runtime/registry). Routes, pages, the overseers' tools and
  the owner page read the statecharts in memory and answer in the same shapes as before; no route
  reads a state file.
- **Links are set when they are made, never inferred.** A gathering session knows its gap, its
  conflict, the session it came from and who started it (`started {by, overseerId?, why?}` in its
  start data, §app.baton/goal-and-loadout, kept by a gap's gathering and a planned one too); a decision knows its gathering session and its gap; a
  coding session knows its gap and the decisions it builds. Nothing is matched from words.
- **One engine per attached org and per standalone project, one queue each** (§app.projects/standalone).
  The project's statecharts are `project/<p>`, `watch/<p>` and `build/<p>/<s>`, with no org in their
  ids or data; the org's are its own plus `placement/<o>/<p>` (§app.projects/placement, §app.projects/seam).
  Every event for an engine (an operator's act, a tool
  call, a person's message, a timer, an effect's result) is taken one at a time, in order, so what
  a guard reads can't change between the check and the act. A move that reaches other statecharts (a
  person leaving clears the owner, the stakeholder, and moves every baton they hold) is one step:
  all of it happens, or none of it. Timers are part of the statecharts (a lease, a stall, midnight, the
  next look, a hold, the 24 hours between owner updates, the 2-second settle debounce, a wrap-up
  running too long), so a restart loses none of them; one that came due while the server was down
  fires when it starts, in the order they were due. A gathering or coding session whose turn was
  running when the server stopped reads as idle once it starts again, never as still working.
- **In the workspace repo.** The portable statecharts' snapshots are files under `statecharts/` in the org's
  workspace repo, and the transition log is `statecharts/log/<yyyy-mm>.jsonl` there, committed with the
  workspace commits (§app.organizations/workspace-repo); the host-local statecharts live under
  `<stateRoot>/statecharts/<org>/`. One step's snapshots, log rows and history events (§app.org-history/durability) are written
  together, through a journal, so a crash never leaves half a step. Each log row carries its own key
  (`k`), so a replay writes it once. Any act may therefore be refused with "History can't be saved
  right now: {why}. Nothing was done.", or answered "Saved, but not applied yet: it takes effect
  when the workspace reloads." (§app.org-history/durability). Sova writes no `baton.json`, `decisions.json`,
  `conflicts.json`, `started.json`, `roster.json`, `projects.json`, `org.json`, overseer
  `state.json` or `holder.json`, and no pause list in the attach index.
- **A statechart file that doesn't load** (a hand edit, conflict markers after a pull, an unknown
  version) is a workspace problem, shown as the others are (§app.organizations/org-page: the banner
  and the Settings tab's dot) as "{file} can't be read: {why}"; so is a journal or a log file that
  doesn't parse; the rest of the org loads, nothing overwrites
  the file, and every act that would reach that session is refused whole with "The workspace repo
  has a problem: {file} can't be read. Fix or restore it, then reload." until **Reload** on the
  problem's banner loads it. People on a share page get the page's usual busy answer, never that
  sentence. So is a session whose snapshot loads but can't resume when the org opens: the rest
  of the org resumes and its past-due timers fire. Reload retries every session with a problem, so
  one that couldn't resume because another session's file was broken clears once that file is
  restored, with no restart. A session whose file can't be read never makes another one a
  problem: an organization whose person's file is broken still opens and acts; that person misses
  the organization's news meanwhile, and after Reload it is caught up. So is a session whose timer fails each time it comes
  due: its timers wait while every other session's fire and every act goes through, until one of
  its own steps succeeds, or Reload gives them another go. A link notification to a session that exists
  nowhere (a host-local watch a clone doesn't carry, a deleted session) is dropped and that session
  is taken off the watchers, never failing the step; an explicit send to one is still refused.
- **The transition log is the history.** One row per event a statechart took or refused (except a
  git check of a coding session's branch that changes nothing, §app.project-overseer/coding-worktrees): when, which
  session, the event, who (`operator`, `overseer`, `system`, `model`, `person`, and `via:
  "overseer"` for the global Overseer acting for the operator), the configuration before and after,
  what changed, and for a refusal its sentence. It never holds a link token or hash, a contact
  value (`[contact]`), the About text (its hash and length only) or anything a person wrote. The
  overseer's activity list, the Pipeline's timelines (§app.project-overseer/pipeline) and each
  "Last looked" line are read from it. Beside it, the org's history (§app/org-history) records each captured
  happening with its actors, explicit links and recorded reasons; neither is the state.
- **Versions and recovery.** Each statechart carries a version, and a snapshot saved by an older
  version is migrated when it loads, through each version's migration in turn; a statechart change never
  starts sessions fresh. A lost or broken snapshot is recovered from the workspace repo's history,
  never rebuilt from the log (the log is redacted); checking the log against the snapshots is
  §app.project-overseer/log-verify's, and restores nothing.
- **The engine.** `statecharts/` is a ClojureScript project on com.fulcrologic/statecharts: the
  statecharts, and an engine around them (spawning a session from a step, link notifications to the
  sessions that watch another, host invocations for a look, a reply, a wrap-up and a reconcile
  run, effects with results, each run at most once by its key, held effects
  (§app.project-overseer/holds), declared corrections and a free set-state
  (§app.project-overseer/corrections), a durable delayed-event queue, a side-effect-free trial,
  enabled events with the sentence a refused one would get, dump and load with migrations, and at
  most `maxMicrosteps` microsteps per event, else a typed step-limit error and the whole call
  rolled back). Every call is atomic: it changes nothing, or it commits. Before an outside event,
  every timer due at or before it fires first. Its contract is
  `statecharts/src/sova/statecharts/engine/API.md`; the TS host that runs one engine per org is
  `server/org-host/`.
- **The bundle.** `server/vendor/statecharts.js` is its one-file ESM release build, vendored. Only
  `node scripts/build-statecharts.mjs` rebuilds it (a JVM and the Clojure CLI; it refuses
  uncommitted statechart sources, the build is byte-reproducible, `--check` compares a fresh build with
  the vendored file, `--test` runs the CLJS tests). `pnpm build` and `pnpm test` never build it and
  need no JVM. `server/statecharts.ts` types the bundle's API; a step limit surfaces as
  `StatechartsStepLimitError`.
- **The replay.** `server/statecharts-replay.ts` replays traces (`server/fixtures/statecharts/`:
  real ones from the lab, anonymized, and synthetic edge cases) through the shipped statecharts on a
  virtual clock, and its test requires zero unexplained divergences. The transition log is now the
  record a trace is taken from; the old miner is gone.
- **Tested by enumeration.** Each statechart's tests send every act event in every reachable
  configuration under every kind of caller (the operator, an attended turn, the overseer on its own
  and the Project Assistant with each power On and Off, paused, an empty roster, archived, each limit reached, the global Overseer with and without a confirm card), and
  check that an event is taken exactly when the trial says it would be, and that each refusal is
  one of the documented sentences.

## §app.project-overseer/log-verify — Checking the log against the snapshots

- **Checking the log against the snapshots.** `pnpm statecharts rebuild --verify <org>` replays
  each session's transition log from its start on the current statecharts, in a scratch engine where
  every other session only takes events. It lists each session whose replayed states, links (its
  links and watchers), timers or holds differ from its snapshot, with the first step where the
  replay went another way. A session whose log doesn't reach back to its start is listed too, as
  is one with log rows but no snapshot, or a snapshot but no log rows. It restores nothing and writes nothing; it exits 1 when any
  session is listed.
- The log holds no message text, contact values or About text, so a difference can come from a
  guard that read them: the check is a diagnostic, never a restore. To make the replay possible, a
  log row also carries (scrubbed like the rest) the start data of a session the host started, the
  run a report answers, a set-state's patch, and the engine's own time when `at` was moved on to
  keep it unique.

## §app.project-overseer/drive — What the statecharts start on their own

- **What can be decided from facts and timers, the statechart does.** An act the statechart can decide from
  what its sessions record and from its timers is a transition of the statechart, taken when its facts
  hold, only while its power is On in the overseer column (§app.project-overseer/autonomy-levels),
  never under a brake (paused by an attach, an empty roster), never while the project is archived, and never for a gap on hold
  (§app.project-overseer/pipeline). The model's judgment is kept for what needs it: which gaps
  exist, whom to ask and in what words, what a person meant, an owner area's fit, an update's text.
- **What it starts:**
  - **Always, reconcile**: when a gathering session of a gap ends (done or closed) with at least one
    decision recorded, the project's reconciler is asked to run (§app.requirements/reconciler).
    With Reconcile decisions off, nothing runs and the run's error says why. It reaches no person
    and no code, so it is not held.
  - **`gather`, a planned gathering**: the overseer may always file a gathering on a gap as a plan (to
    whom, the public title, the question, the goal: `sova_start_gathering` or `sova_offer` with
    `plan: true`), kept on the gap's item; the statechart starts it once `gather` is On. It is
    never started again to the same people after an attempt that ended with no decisions.
  - **`gather`, closing a superseded gathering**: once a newer gathering session on the same gap to the
    same person is open, the statechart closes its own older one that nobody wrote in.
  - **`promote`, promotion**: a gap's drafted decisions whose authors own their owner area are promoted
    (§app.requirements/promotion); one out of its author's area is never, and waits for the
    operator.
  - **`codingStart`, a build**: when every live decision of a gap is promoted, none is built, and no coding
    session of the gap is working, starting or held, nor any there but ones that came to nothing
    (§app.project-overseer/gaps), the statechart starts one
    (§app.project-overseer/coding-worktrees) with a first prompt composed without a model: the
    decisions' record ids and statements, and the commit paragraph. A build of the gap that comes to
    nothing therefore gets a replacement queued, for the same decisions: held first as every build the
    statechart starts is (10 minutes unless the project sets another, §app.project-overseer/holds), it can be
    cancelled until then, and starts by itself after if the check just before a start finds nothing left
    (§app.project-overseer/gaps). An automatic build is tried once: one cancelled, refused (by the limit on
    coding sessions at once, say, §app.project-overseer/limits) or stopped at the end of its hold isn't tried
    again, and the gap waits for a start by hand. So does one whose hold ended while the server was down.
- **Off, it says why.** A drive whose power is Off (or braked) does not fire, and the gap's timeline
  notes once why ("{Power} is off for the overseer on its own.").
- **It also keeps doing what Sova did on its own before**, whatever the switches: a person leaving and what
  follows, clearing the owner and a main stakeholder who left, a lease lapsing, the message limit
  handing a session to the operator, a wrap-up and its time limit, a settle session's decision
  reconciled after 2 seconds, re-routing closing the old settle session, held items released,
  stall reasons, looks, commits and pushes. These are never held.
- **Counted like the overseer's own.** A statechart-started act counts on the same day's allowance as
  the overseer's runs on its own and stops at the same at-once limits
  (§app.project-overseer/limits): refused, or held, the same way, and logged. A promotion counts
  promotions, a build a coding session started (and the coding sessions running), a planned
  gathering a gathering session started (and the gathering sessions open); a reconcile request and
  closing a superseded gathering count nothing.
- **Held first.** Of these, the acts that reach a person or the client's code (a gathering started
  or closed, a promotion, a build) wait in a hold first (§app.project-overseer/holds).
- **Merge stays the operator's.** No statechart and no model merges a branch or removes a worktree
  (§app.project-overseer/coding-worktrees).

## §app.project-overseer/holds — Acts that reach people or the code wait first

- **What is held.** An act that reaches a person or the client's code — starting a gathering
  session or an offer, closing one, promoting decisions, starting a coding session or sending one
  a prompt, posting an owner update, messaging a person on WhatsApp (§app.outreach/send),
  approving or declining a referral, publishing a preview link (§app.project-overseer/previews) —
  waits in a **hold**
  before it is done, when a statechart starts it on its own (§app.project-overseer/drive) or the
  overseer's own tool call makes it in a run the operator did not start
  (§app.project-overseer/autonomy-levels). Never held: acts in a turn the operator started, the
  operator's own clicks, and what Sova did on its own before (a person leaving and what follows, a
  lease lapsing, the message limit, a re-route closing the old settle session, a wrap-up). A
  reconcile run reaches nobody and is not held, and neither is turning a preview link off, which
  only takes something away.
- **Checked when held, and again when it goes.** An act is held only if it passes every guard then (its power in the caller's column, the brakes, archived, whether the statechart can take it, the at-once limits, the
  allowance left); refused then, it is refused at once and nothing is held. When the hold ends it goes ahead unless it was cancelled (nothing approves it, §app.project-overseer/reviews); it goes through every guard again with what holds at that moment: one now refused (its power turned Off, a brake on, the project archived, the gap put on hold, a limit reached) is
  dropped and logged with its sentence. An act counts against its allowance only when it is taken;
  a cancelled or dropped hold counts nothing. What the act then did is its own outcome, not the
  release's: a WhatsApp message that is refused or fails when it goes is "not sent", with its reason,
  to the overseer's `sova_hold` approval, its feed and Needs you (§app.outreach/send). One released
  while its organization's WhatsApp number is down waits for that number to come back, held again
  and still cancellable, at most 24 h from its first wait, then goes ahead and is not sent if the
  number is still down (§app.outreach/send).
- **How long.** `holdMin` in the project's `overseer.json`: a whole number of minutes from 0 to
  1440, default 10; 0 means nothing is held and each act goes ahead at once. `PATCH …/overseer
  {holdMin}` refuses any other value whole, 400, "The hold must be a whole number of minutes from 0
  to 1440 (0: no hold)."; a hand-edited bad value reads as 10, one over 1440 as 1440. `GET` and
  `PATCH …/overseer` answer it in `settings.holdMin`. A change applies to acts held from then on;
  an act already held keeps the time it was given. The hold is a statechart timer: a restart neither
  loses nor extends it.
- **Seen and cancelled by the operator.** Each held act is an act-tier item in Needs you
  (§app.overseer/attention-digest), kind `held-act`, with no phone notification: "{what} starts in
  {n} min unless you cancel it." (`what` names the act, whom it reaches and about what, never a gap's id: "A gathering with Sam
  Okafor: Pricing tier names", "A gathering with you: …", "An offer to 3 people: …", "A coding
  session for {gap title}"; an act that reaches no one keeps the statechart's own words). The Organizations region's Needs you lists them first, soonest
  on top, each a row naming the project and the org, the sentence, recounted as time passes, its hover text,
  opening the project page, with **Cancel** beside it; the project page's Pipeline card lists the
  project's held acts first, under "Waiting to start", soonest first, the go-ahead time as each
  one's title ("Goes ahead at {stamp}."), each with **Cancel** ("Cancel: {what}"); the operator's Cancel needs no reason. Once its time is up and until it has
  gone, a held act's hover text reads "{what} is starting now." instead. Cancel (`POST /api/projects/:pid/held/:holdId/cancel`)
  drops it and it never runs; it says "Cancelled. {what} won't happen.", or the server's sentence
  when it can't (404 for an unknown hold; 409 once it already went ahead), and Needs you is read
  again at once. A held act's id is its session's id and the statechart's hold id (`<session>:<hold>`),
  so two acts held with the same statechart hold id in different sessions are told apart: the Pipeline
  and Needs you list both, and Cancel cancels only the one it names. The overseer's `sova_hold`
  takes that id; it also takes a bare statechart hold id while that id names one held act of the
  project, and otherwise refuses (409, "Several held acts are {id}: name one by its id from
  sova_pipeline ({full ids})."; 404, "No held act {id} in this project: sova_pipeline lists
  them."). The item goes when the act goes ahead, is dropped or is cancelled. The org card's
  Needs-you line counts them ("{n} held act(s)"), and so does the org page's Projects tab dot.
- **Seen and cancelled by the overseer.** Every look lists the acts held for its project, and a
  tool reads them (§app.project-overseer/statechart-tools). The overseer may cancel one with a reason (a
  declared correction, §app.project-overseer/corrections); the reason is logged and shown on the
  gap's timeline.
- **Merging a branch** is never held and never started by a statechart or a model: it stays the
  operator's (§app.project-overseer/coding-worktrees).

## §app.project-overseer/reviews — The overseer's feed

- **The feed.** Every move of a statechart session of the project (a gathering, a decision, a
  conflict, the reconciler, a gap, a coding session, the project itself) that changes where
  something stands or reaches a person or the code, and every refusal, correction and held act,
  reaches its overseer as a typed feed entry: when, which session, the event, who moved it, the states before and after, and
  the effects it asked for, redacted exactly as the transition log is (no contact value, no link,
  no About text, nothing a person wrote; §app.project-overseer/statecharts). Its next look lists the
  entries since the one before, as data, never instructions, after the project's held acts, and `sova_pipeline` reads them. Every transition of every statechart
  declares whether it is fed or quiet; quiet ones (a timer re-armed, a lease renewed, a stall clock,
  the reconciler's own steps, the hourly commits and pushes, bookkeeping) are logged all the same,
  and `sova_pipeline` returns them too, marked quiet. A move alone never wakes the overseer.
- **No confirmation step.** No held act waits for the overseer's own approval: the old checklist of
  kinds that needed it (`confirmKinds`) is gone, and the file's old list is read and ignored. A held
  act goes ahead when its hold ends unless someone cancelled it; the operator's control in Needs you
  is Cancel, and the overseer may cancel one with a reason (`sova_hold`, op `cancel`).
- The declared corrections stay the overseer's at any time (§app.project-overseer/corrections).

## §app.project-overseer/corrections — The overseer corrects a statechart, within declared bounds

- **Declared corrections.** Each statechart declares the corrections it accepts, each with its own
  guard, the power it needs and a required reason. A held act is cancelled with `sova_hold` (op
  `cancel`, always allowed; §app.project-overseer/holds); every other correction goes
  through `sova_correct {session, correction, reason, …}`, on this project's sessions only:
  - reopen a done gap (back to deciding; power `bookkeeping`);
  - skip a stall: a gap stalled while starting a gathering or a build goes back to where it came
    from (`bookkeeping`);
  - re-link a gathering or coding session to another gap of the same project (`bookkeeping`);
  - record a coding session's branch as merged by a given commit, when git can't be read (`markMerged`);
  - clear the reconciler's failed run so it can run again (`bookkeeping`).
  A correction without a reason is refused with "A correction needs a reason: say why."; one its
  guard or the power refuses changes nothing and says why. Taken or refused, it is logged with its
  reason, and the gap's timeline shows it (§app.project-overseer/pipeline).
- **Free corrections only in the operator's turn.** Setting a statechart session to any configuration
  it has (its states and data, running what leaving and entering them runs) is `sova_set_state
  {session, states, reason}`, allowed only to the project overseer in a turn the operator started
  (§app.project-overseer/autonomy-levels), with a reason, logged; never to the global Overseer.
  Anyone else is refused: "Setting a statechart's state directly is allowed only to the project overseer
  in a turn the operator started. Use one of its declared corrections." A run on its own may use only the declared corrections, and the operator's page
  has no such control.

## §app.project-overseer/statechart-tools — The overseer reads its project's statecharts

- `sova_pipeline` (read) lists the project's gaps — each one's phase, time in that phase, whether
  it has stalled, and its gathering sessions, decisions and coding sessions — its held acts, and
  the project's feed (§app.project-overseer/reviews; the quiet moves too, on request); and, for one
  statechart session, its configuration, the events it would take now with, for each it wouldn't, the
  sentence that would refuse it, and the corrections it declares. These
  tools read only; they never show a contact value, a link or
  the About text.
- It may start a statechart session its powers allow (a gap's item, for a gap it files), and correct
  one (§app.project-overseer/corrections).

## §app.project-overseer/pipeline — The project page's Pipeline

- **A card on the Requirements tab.** The project page has a **Pipeline** card on its
  Requirements tab (§app.organizations/project-page), shown while it has a row or a held act: one row for each gap the overseer filed (§app.project-overseer/gaps), from the
  gaps' statecharts (`GET /api/orgs/:id/projects/:pid/pipeline`, while placed), re-read every 10 seconds while the tab
  shows and reconciled in place, so an open timeline and focus survive. The project's held acts
  come first, under "Waiting to start" (§app.project-overseer/holds). A line under the title counts
  the rows: "{n} gap(s) open · {n} stalled · {n} on hold · {n} done.", leaving out parts that are
  zero. With no gap and no held act the card is left out and the tab's counts line names it.
- **Each row**: the gap's title; its stage as a chip (Open, Gathering, Deciding, Promoted, Done,
  On hold), warn when its state needs the operator, is in conflict or was edited in the spec, error
  when its build failed, accent with the live dot while a build works; beside it the state in
  words: Nobody asked yet, Starting a gathering, Asking, Needs you, Not compared yet, In conflict,
  Ready to promote, Edited in the spec, Waiting for a build, Starting a build, Building, Built, not
  merged, Build failed, Merged, not yet verified, Built and verified, On hold (a state it doesn't
  know reads as its own words). A gap reads Needs you only while one of its gatherings waits on the
  operator (it is with them and they haven't replied); once they reply it is back to Asking, and
  the Needs-you stall clock stops. A gap whose only build came to nothing (§app.project-overseer/gaps) reads
  Waiting for a build again, that build still listed among its sessions. Then a line "{state} · for {duration} · §gap/<name>" ("just now" under a
  minute); a **Stalled** warn chip once it waited past the stall time in one state (3 days, not a
  setting), titled "Waiting past its stall time: {state} for {duration}. The overseer was asked to
  look." (without "for {duration}" under a minute); and, while on hold, "Resume puts it back where it was: {state}."; while a follow-up gathering on the
  gap runs, "A follow-up gathering is asking." or, in warn, "A follow-up gathering needs you."
- **Order**: what waits on the operator or failed first, then stalled ones, then in pipeline
  order, on hold after, done and dropped last; ties, the longest in its state first, then title.
- **Its sessions**, each a row of at least 44px: every gathering session of the gap (Gathering,
  "With {holder}", Open, Needs you, Done or Closed), every coding session (Build: Working, Last turn
  failed, No commits yet, Not merged, Merged, New commits since merge or Idle; one whose mode could
  not be set, and so was never prompted, shows "Started, but not prompted: its mode could not be
  set." under its link, in warn), each a link, or its
  words with no link, titled "On another host", when it is on another host; and its decisions as
  one disclosure ("Decision" or "{n} decisions", with "{n} promoted, {n} drafted…" in the Decisions
  card's words) listing each statement with its state, a press bringing that decision's row on the
  Decisions card into view and focusing it.
- **Hold Gap / Resume Gap** ("Hold {title}" / "Resume {title}"; the operator's, shown only when the
  gap's statechart would take it, `POST …/pipeline/:itemId/hold` or `…/resume`): on hold, nothing starts
  for the gap, on its own or by the overseer, until Resume puts it back in the state it was in.
  Done, it says "{title} is on hold. Nothing starts for it until you resume it." or "{title} is
  back where it was: {state}."; refused, the server's sentence (409) under the title: "{gap} is already on
  hold.", "{gap} is not on hold.", or, for a dropped gap, "This idea was dropped; dropped is final.
  File a new idea instead."
- **Timeline** (a toggle on each row, `GET …/pipeline/:itemId/timeline`, `?quiet=1` adding the quiet moves): every move of the gap
  and of its sessions that its overseer's feed carries (quiet ones are left out,
  §app.project-overseer/reviews), from the transition log (§app.project-overseer/statecharts), newest
  first,
  each with its time ("14:06" today, "Mar 4 14:06" before, with the year when it isn't this year),
  what happened as a sentence (each statechart event has its own: "The overseer filed this gap.", "A held
  act waits for the overseer's review.", "A person was sent a WhatsApp message.", "The session was retired: the project keeps the 200
  sessions it started most recently, and this one was finished."; the project's running copies
  (§app.project-services/callers) have two, `services/down` "A running copy of the project was
  stopped." and `services/run` "A running copy of the project was started or changed.", and its
  shares one, `services/share` "A running copy of the project was shared."; a move with no sentence is
  quiet, never a raw event name), who (You, You via the Overseer, Overseer, Sova, or a person's name), the
  move ("{from} → {to}"), and "Reason: …" for a correction or a cancel, "Refused: …" for a refusal.
  With none: "Nothing has moved yet."
