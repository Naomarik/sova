# §app/settings-dialog — Settings dialog
> Part of the Sova design spec · [overview](../design/overview.md)

The sidebar foot's Agents row ends in a gear. It opens the Settings modal: a left tab rail and
one panel, wider than the product's question-asking modals because two panes have to fit beside
each other (§design/ground-rules and §design/deviations record the deviation). There is no route and no URL — Settings is a modal
the session stays behind, closed by the scrim, Esc, or its Close button (Cancel while anything
is unsaved, which discards it, §app.settings-dialog/save-bar). A number box in a form that waits
for Save keeps whatever you type in it, red until it is valid (§app.settings-dialog/number-boxes).

The rail is the structure: each settings screen is one tab, 22 in five groups, each under its
group's name: **Personal settings** (General, Themes, Keyboard, Notifications, Voice), **Models and
access** (Accounts, Models, Profiles), **Agent behavior** (Alignment, Overseer, Decisions, Summaries,
Memory), **Tools and services** (Extensions, MCP Servers, Search, Experimental) and **Projects and
sharing** (Merge Queue, Hand-off defaults, Mesh, Public links, Outreach). A screen's name is the same
everywhere: in the rail, as the title at the top of its panel, and in every "Settings → Name" a screen,
a message or the Overseer prints, all read from one table (`shared/settings-screen-names.ts`); a
screen's address (`#/settings/<id>`) keeps its id whatever its name. Keyboard holds the person's keys and keyboard sets (§app.keyboard/settings-tab).
While the rail can't show every tab, a row under it says how many are below and the group the
first of them is in ("9 more below", "Tools and services"); pressing it brings that group to the top,
and it goes once the last tab shows. A tab whose screen holds unsaved changes ends in a small dot,
and its name says so ("Overseer, unsaved changes").
Merge Queue shows one project's queue settings at a time (§app.merge-queue/settings): a project's
**Queue Settings** opens it on that project, and its picker switches project.
Tabs move with the arrow keys, in the rail's order, as well as the pointer, and the selected tab has focus on open: the
two have to name the same screen. When a link inside a screen switches to another screen (Accounts' Open Models)
while focus was in the old panel, the new screen's title takes focus, its heading focusable for that; a rail click
keeps focus on the rail, a section request leaves focus to the section scroller, and Try Again keeps its own focus. The gear opens General; the mode menu's **Configure Delegate** gear
(§chat/mode-menu) opens Profiles directly, on that chat's profile at its Models part, and nothing else about the chat changes. Which tab is open lives in
`src/lib/settings-nav.ts`, so a control deep in a pane can open it without a callback chain. The
active tab is the only filled thing in the rail — an accent tint, never an accent label, because
§design/ground-rules spends accent on the primary, live, and focus — and the rail carries no fill of its own, so
that tint has something to read against in both themes. Hovering a tab changes its ink only, never a
fill or an underline. Under 768px the same markup arrives as a sheet: the panel draws the sheet's
grip, and the rail turns into one line above it, the screens' names with each group's short name
inline (Personal, Models, Agents, Tools, Projects) and a rule where a group starts; that line scrolls
sideways and the sheet never does, every tab a 44px target, and the active tab keeps its tint.
Every button inside a screen's panel is at least 44px tall on a phone too.
Inside the frame every screen lays its settings out the same way, the shared form layout
(§design.forms/layout): one bordered list per run of values, labels at the left, controls ending on
one line at the right, rows that open in place (§design.forms/opening-rows), and one panel for a
state with something to do about it (§design.forms/status-panels). Keyboard's long list of keys is
the dense form of it. A radio's words stand beside it (§design.forms/toggles); a choice card (a theme, a merge queue
choice) has one even outline, the accent's when chosen, never a thicker edge on any side, and
hovering it changes the outline, never a fill; a status chip shows a dot and its word.
Where a screen already shows a file or folder path (its "Stored in" line, an extension's folder), a
**Copy Path** button follows it; no screen shows a path only to offer one.
The head holds **Find a setting** (§app.settings-dialog/find) and, beside each screen's title, where its
settings are kept and how they save (§app.settings-dialog/screen-head). Each screen loads when it is first
opened (§app.settings-dialog/screen-loading), and a link can open a screen at one of its sections
(§app.settings-dialog/section-addresses).

## §app.settings-dialog/find — Find a setting

**The dialog's head holds "Find a setting · all 22" beside its title**, the count read from the
screen list. Pressing it, or `/` anywhere in the dialog but where you are typing (a switch, a radio
or a button is not typing), opens a box under the head
with the cursor in a search field. Empty, the box lists every screen in its group, the five groups
side by side (two columns in the folded sheet), the open screen's row ending in "Open" and a screen
holding unsaved changes in "Changed". Typed into, it lists what the words find, best first: a screen
by its name or an old name ("Organizations" finds Hand-off defaults), a headed section of a screen by
its heading ("Limits"; every screen is rebuilt on the kit and offers every section its page lists), a setting, button or fact by its label, its words and its old names, each row
saying which screen it is on, and the section where its screen names one ("In Overseer"). A setting whose section
hit would say the same thing is one hit with the section — when it is the section's only item, or its label is the
section's heading — carrying the setting's words and opening the section at that row; the one hit reads the setting's
own name when it differs from the section's heading ("Ingress port", not "Through another computer") and the heading
when they agree, and otherwise the section and the setting stay two hits. A folded hit found by its section's heading
shows the section's name on its line too, beside the screen ("Ingress port" with "In Public links · Through another
computer"). The index
is built only from the declarations' fixed words, the screen list and the screens' sections: a secret
is never listed, and a setting another setting hides, or this computer can't have, is listed only
while the server says it is shown and available here, a section only while something in it is; when
that can't be read, or the server hasn't answered within 2 seconds, it is left out. A setting is shown
only while its own condition holds and the setting its condition names is itself shown, following the
whole chain (Mesh's Sync subscriptions follows Logins, which follows the mesh being on); an unknown
fact in the chain leaves everything below it out. A section or a view whose page condition fails —
over a setting's draft or a probe fact — is hidden, and its rows are left out of the find box. No saved value (a server, a login, a model, a project) can ever
be a hit. Arrow keys move through the rows, Enter opens the
chosen one (when none is, the first match; on the empty list, nothing), a press on a row opens it, and the line under the rows says
what to do or how many match ("2 matches. Enter opens the first.", "Nothing matches "x". Clear the
box to see all 22."). Opening a row shows its screen, and where the row names a section, scrolls
the screen to it and puts focus on its heading; when the row is one declaration in that section (a setting, a button,
a fact), the section scrolls the declaration's row into view and the row takes focus instead (General's Server,
the Overseer's Limits, a profile's Spec writer). A section without a heading is a destination too when the destination
is the section itself: opening its section address, or an item hit whose row is never drawn, scrolls to the section
and focuses its first row (made focusable for the moment when it can't take focus; e.g. Alignment's reset block); an untitled section adds no words of its own to search, only its items' existing words
finding it. An item hit whose row is drawn scrolls to and focuses that row whatever kind of section holds it. A hit on a
button lands on the button itself, also one in a line of buttons or in a list's heading (Add Server, Add
Extension); while the button is off, the box around it takes the focus. A hit
whose row is never drawn gives up one second after the screen has drawn — its section in the panel, or, for a hit
naming no section, its code and read landed — and lands on its section (its heading, or its first row when it has
none), or on the screen's top and title when the hit names no section; a section that may still come is never given
up on. From a focused heading or row (tabindex
-1), Tab goes to the next tabbable control after it in document order and Shift+Tab to the one before, never back to
the top of the dialog. Esc, a press outside it, or a second press on the trigger closes the box
alone, never the dialog; Esc does so even after Tab has taken focus out of the box, and only the
next Esc closes the dialog.

## §app.settings-dialog/screen-head — Where a screen is kept and how it saves

**Beside each screen's title, the screen says once where its settings are kept and how a change to
them is saved, when every setting it draws agrees.** The place is a tag in Sova's one chip, its word
the place's own name (This browser, This computer, This host, Project file, Per project); how it
saves is one fixed phrase per kind of save (Applies when you save, Saves immediately, Applies after
you confirm, Acts immediately, Read-only), after a small icon of its kind: a bolt where a change
takes effect at once (saved or acted), a pencil where it waits for Save Changes, a check where it
waits for its own confirm, a lock where nothing can change. The icon is decoration; the phrase says it. Only the settings the screen draws count: its buttons act and
its facts are read, so neither decides the head. A setting the screen doesn't draw never decides it
either: one its page doesn't place (a screen the kit draws hands its page's placed settings), or one
hidden now (its visibleWhen fails, or the setting that condition names is hidden). The head reads no
values, so an unknown condition reads as not holding, as it does for Find with no facts; a screen not
yet kit-drawn keeps its declared settings, less the hidden ones. Being set outside Settings doesn't
by itself leave a setting out: Summaries' line model is set elsewhere only for its limits and is
drawn on its screen. A screen whose settings are kept in two places
says no place at its head, and one whose settings save two ways says no phrase; its rows say it
where they differ. When a change takes effect is said only where that timing is proven; no screen
has that proof yet, so no screen prints a when-line (the user's decision), and one function decides
it for every row once a source of proven timings exists. Whether a kept place is synced to other
computers isn't shown at the head yet. Folded, the words go on their own line under the title, never
beside it.

## §app.settings-dialog/section-addresses — A link to a section

**`#/settings/<screen>/section/<id>` opens Settings at one section of a screen**, over the page it was
followed from, as `#/settings/<screen>` opens the screen; the screen's id stays whatever its name
(the retired `subagents` still opens Profiles). A section's id is the one its screen's page list gives
it, and it never changes, so an old link keeps naming the same section. Every way in that opened
Settings before keeps opening what it did: a screen, a project's queue (`#/settings/merge-queue/<project>`),
a provider's account (`#/settings/accounts/<provider>`). A link naming a section its screen doesn't have,
one hidden right now, or one this computer can't have opens the screen instead, which says why in a
line at its top until another screen opens; a link whose section part isn't a section id at all says
only that the link isn't valid, never repeating what it held. An unknown screen opens nothing. The sections a link can name are the
ones each screen's page lists, and the places inside them its items answer to (a profile's Spec writer);
whether one is hidden or unavailable comes from the settings it holds, as the server says when the link
is followed; an answer that hasn't come within 2 seconds counts as unknown, so a link never waits on it.
The whole visibleWhen chain decides: a setting is hidden when its condition fails or the setting it
names is hidden, and the notice gives the first failing link's reason (Mesh's Sync subscriptions under
a mesh that is off says "Turn on the mesh first."). Every screen is rebuilt on the kit and gives every section its page
lists, and the places inside them its items answer to (General's Server, the Overseer's Limits and a
profile's Spec writer open there as they did). Opening a section scrolls the screen to it and puts focus
on its heading. If the sections can't be read, the link opens its screen.

## §app.settings-dialog/screen-loading — A screen loads when it opens

**Opening Settings loads its frame and the open screen, never every screen.** The frame is the head, the
rail, the footer and the find box's trigger; each screen loads when its tab first opens, and starts
sooner when the pointer or focus reaches its rail row, or when it is the open tab's neighbour in the
rail, so stepping to it rarely waits. While a screen loads, its panel already shows its title with
"Loading Name…" under it; the head's where-kept and save words come with the screen. A screen that
can't load keeps its title and says "Couldn't load Name." with "Check the connection to Sova, then
try again." and **Try Again**, which loads it afresh. A link to a section waits for its screen, then
scrolls to the section. The find box's index loads the first time the box opens, or sooner when its
trigger is pointed at or focused; until it comes a search says "Loading the search…", and when it
can't load, "Couldn't load the search. Close the box and open it again to try again." The app's first load carries none of
Settings but its openers.

## §app.settings-dialog/one-height — One height

**The dialog is the same height whichever tab is open.** Its height comes from the viewport —
`min(880px, 100dvh - --space-8)`, and `85dvh` in the folded sheet — not from the panel's content,
and the panel scrolls inside it (`.settings-panel`, `overflow-y: auto`). Unfolded, its width is
`min(1120px, 100vw - --space-8)`, so a wide window gets a bigger dialog that is still a modal.

This is a correction, and the bug names the rule: while the height followed the content, Themes
filled the viewport and Experimental came in at a few hundred pixels, so switching between them
resized the window under the pointer and moved the rail's own tab buttons out from under the
finger that was aiming at them. A rail you have to re-find after every press is not a rail.

The head, the rail and the foot never scroll or shrink — Close and Save Changes are reachable at
every viewport —
and on a short window the floor under the body gives way rather than the foot: the panel is the
part that already knows how to scroll. Adding a tab is then a content question only; no screen
can change the dialog's size by being long or short.

Nor can a click or a focus move its frame: pressing or tabbing to a switch low in a long list
(Models) scrolls only that list, as far as the switch's row, while the title, the tabs and the foot
stay put (§app/shell, Dialogs) — a correction, since a frame focus could still scroll and switch
inputs hidden against the dialog rather than their rows once slid the whole dialog up out of view.

## §app.settings-dialog/general — General

- **Compress thinking & tool calls** — a default-on browser-local switch, applied immediately to every open transcript and stored in `localStorage["sova:compress-work"]`. Only `"false"` disables it; missing, unreadable, or corrupt values mean on. On selects the compact work timeline; off restores the original cards (§chat.work-chain-setting/preference).

The first tab, in two parts. Above: how **this browser** draws Sova. Nothing there is written to
the machine — no policy file, no server endpoint — which is the line between those settings and
Models, where a switch is a rule every session obeys. Below, under the headings **Server · this
machine** and **Updates · this machine**: this machine's server and its updates (§app/updates),
the parts of General the server keeps. The panel's intro says so ("How this browser draws Sova.
The first settings stay in this browser; another device keeps its own. The server and its updates,
below, are this machine's."), because "settings" in a tool with a shared config
file is otherwise an open question.

- **Sessions in Recent** — how many rows the sidebar's Recent region shows
(§app.session-list/recent). A number box, **3 to 20, 5 by default**: the form kit's text box with
a numeric keyboard (§design/forms), which keeps what was typed. This is the
**only** control for that count: the region itself carries none, because a count settable in two
places is a count that disagrees in one of them.

  3 is the floor and it is enforced in the rule rather than by the input's `min`, since a typed
  value, a pasted one and a hand-edited `localStorage` all arrive past the spinner. Below 3 the
  region is a row with neighbours, which the open session alone can fill.

  It saves as you type: a valid number moves the sidebar on the
  keystroke. An invalid one changes nothing: the box is red with "Sessions in Recent must be a
  whole number from 3 to 20." under its hint, rather than silently clamping under the
  caret. Leaving the field is where an unusable draft is repaired to the nearest count that works
  (a fraction rounds, 7.5 to 8; a number past a bound takes that bound; blank or no number at all,
  the default), and the polite region says the new count so the repair isn't silent.

  The value persists in `localStorage["sova:recent-count"]`, like the theme and for the same
  reason: it is this browser's, not the machine's. A stored value that is not a whole number in
  range is the default; a number out of range is clamped.

- **Summary line** — a switch: whether session rows draw their summary line
  (§app.session-list/content-rules, "Row line 2"), the sidebar's and those of the Agents board
  and a project's Sessions tab (§app.insights/team-cards, §app.project-overseer/sessions-list). **On by default.** On, a sidebar row with a summary is three lines: its
  title, its summary and its facts line, its words led by its time (a row with no summary to show
  is two, as with the switch off). Off, a sidebar row is two lines: its title, then what would have been its line 3 (its whose-and-where marks and
  its time first, then worktrees, branch marks, a profile that isn't this computer's default, `restart pending`, chips
  and the row's other facts); every row has a time, so that line is never empty and no row shows a
  topic count in its place (§app.session-list/content-rules "A row with no summary line"). A board or Sessions tab row
  drops its summary line. A never-sent session's draft preview still shows, because it is what
  keeps that row recognizable, and a Needs you row and a project row keep their reason; those rows
  keep their facts on line 3. Nothing else changes: the outline is still written, still sent in the list, and still
  in the session's own Outline — this is how **this browser** draws the list, not whether summaries
  exist. Which model writes them is Summaries, which is the machine's.

  It applies as you flip it, and persists in `localStorage["sova:show-summaries"]` for the same
  reason as the count: it is this browser's, not the machine's. Only the stored value `false` turns
  it off; a missing or unreadable value is on.

- **Session details on hover** — a switch directly under Summary line. **Off by default.** Its
  hint: "Rest the pointer on a session in the sidebar, or Tab to it, and a card beside the list
  shows its full title, summary, status and facts. Needs a mouse or a keyboard." On, a sidebar
  session row opens its details card (§app.session-list/hover-card); off, rows are as they are without it. It
  shows on every device. It applies as you flip it, with no Save and in no form, and persists in
  `localStorage["sova:row-hover-card"]`: this browser's, like its neighbours, so another browser
  or device keeps its own. Only the stored value `true` turns it on; a missing or unreadable value
  is off.

- **Context files and skills · this computer** — after Summary line and before Server · this
  machine, under its own heading: one switch, **New context files and skills start on**, **on by
  default**, with its hint (§chat.context-approval/setting). It is this machine's, not this
  browser's: the server keeps it on this computer only. A flip saves at once and is not part of any
  form, so Save Changes neither stages nor writes it; a save that fails puts the switch back with a
  toast. Turning it off is open to any caller; turning it back on is the operator's own page only.
- **Chats · this computer** — after Context files and skills, under its own heading: **Chat homes**,
  on by default, this computer's, saved at once outside every form (§app.chat-homes/switch; no
  switch for compressing archived chats, which always happens), and the **Chats folder** panel: the folder chats with
  a home are in, a warning when it is missing or not known, and `Change…`, which moves every home to the folder
  you pick (§app.chat-homes/chats-folder). The move is an action that runs on its own confirm, not
  part of any form: Save Changes neither stages nor writes it. Fixed by the server's environment,
  the panel is read-only with the reason and has no `Change…`.
- **Agents' CPU · this computer** — after Chats and before Server · this machine,
  under its own heading: one switch, **Limit agents' CPU**, **off by default**, and when on, the box
  **Agents may use at most [N] of M cores** (§app.load-priority/ceiling). It is this computer's, kept
  by the server; the switch and the box save at once and are not part of any form, so Save Changes
  neither stages nor writes them. Where it can't apply (Linux without systemd, not Sova's installed
  service, a Mac not on Bun), the switch is disabled and its hint says why.
- **Server · this machine** — after the browser's settings and before Updates, under its own
  heading: when this server started, the branch and commit it runs, and **Restart Sova**, an action
  that runs at once after its inline confirm; a copy no service runs shows the block with no button
  and says why (§app.updates/restart). The Chats folder, Server and Updates are one panel each
  (§design.forms/status-panels). It is not part of any form: Save Changes neither stages nor
  writes it.

- **Updates · this machine** — last, under its own heading: its panel says the last check and what it
  found, with the upgrade button, Check Now, Release Notes and an upgrade's progress, and at its foot what runs
  (§app/updates); then, one list, **Update from**
  (and its **Release** or branch), **Check for updates automatically** and **Upgrade automatically**: the form
  **Updates**, staged and written by the dialog's Save Changes (§app.settings-dialog/save-bar);
  Check Now and the upgrade run at once.

## §app.settings-dialog/end-review — End review: a normal per-computer setting, on by default

**End review** is a normal switch on the Settings page, not in Experimental, kept on this computer
and **on by default**. Its hint says: "Before the branch is marked done, reviewers who built none of
it check each changed promise against what you agreed. You get a card of the differences." It covers
only the end check and its differences card (§tools.spec-agreed/check,
§tools.spec-agreed/differences-card); the agreed list, first wording, worker hand-out of the list
and promises, division and worker reports still run when it is off (§tools/spec-agreed).

It is saved per computer in the agent dir, like **How the coordinator briefs**
(§app.team-briefing/mode), in a normal settings file this feature owns
(`<agent dir>/end-review.json`, one module doing the parse and write,
`{ "version": 1, "on": boolean }`). A missing, old, unreadable or unknown-version file reads as
**on**; only a stored off turns it off. It is not synced, and a change is read at the next done
mark, end check or card use and by the chat's next hand-over, and by the Spec tab each time the tab
is read (§app.subagents-pane/spec-tab-differences), so it applies at once without a restart. Every
running chat with Spec on is told of a change on its next turn, whoever starts that turn, and from
then on follows the new setting in place of the old one: a chat that started with Spec on, one that
had it turned on later (§chat.mode-menu/minor-toggle-keeps-prompt), and one reopened since. A turn
already under way keeps the setting it began with. A chat with nothing on record of what it was
told, such as one from an older version, counts as not told yet, and is told once, also where
nothing has changed. One that had Spec on from its start also gets that part of its instructions
rewritten, so its conversation is sent again whole once (§chat.mode-menu/minor-toggle-keeps-prompt).

- **On**: the end check and differences card run as written in §tools.spec-agreed/check and
  §tools.spec-agreed/differences-card: Sova requires a review of every changed promise, every agreed
  line and the whole journey before the done mark, only when spec mode is on and the branch's work
  tree carries a draft holding both `agreed.md` and `first-wording/`, or one that held them and lost
  a file since (§tools.spec-agreed/check), and whose work hasn't landed, or has landed and is owed
  the check again by the rules of §tools.spec-agreed/check (a change for one of its differences
  given out or made since, or an agreed line added since its last done mark); the chat marks the
  branch done as it shows the card, and neither the mark nor a landing waits for the card's answers.
- **Off**: Sova's done-mark gate requires no review (readiness, the merge queue
  and Land read none), and the chat is not told to run the end check or show a differences card: no
  reviewer or review team is started and no card is made. A difference such a review finds is
  recorded like any other and asks you at once (§app.subagents-pane/spec-tab). The chat compares
  affected promises with the code through the normal `spec_review` path as spec mode does today
  (§app.spec-lookup/spec-tool, §tools.spec/mode-reading). The agreed list, first wording, worker
  hand-out of the list and promises, division and worker reports still run; the writing procedure
  and `AGREED.md` hand-over still runs, including this End-review-off notice; the agreed-list
  paragraph the chat gets keeps its agreed-list steps, including the read instruction beginning
  "Before code for a behavior change, or before checking or finishing work that has an agreed list,
  read ..." (naming `$core/../AGREED.md`), and "A small change is one line" (the check line alone is
  left out; each chat paragraph sits within the 180-word cap; raise a cap before dropping a word
  that carries a rule).
- **Also off or not applying**: with spec mode off, or with no draft that has, or ever had, both an
  agreed list and its first wording (a draft begun without them, a documentation-only draft, work
  exempt from drafts), it is the same as off: no review is required and no end check or card runs.

## §app.settings-dialog/models — Models

The second tab, and the one that is not about this browser at all. The policy behind this screen
is shared: `~/.pi/agent/model-policy.json`, written here and read by
**every** session, Sova and TUI alike, per model change, per turn and per spawn. It answers two
questions about every provider and every model:

- **Enabled** — may it be used at all. Off is a prohibition, not a filter: the model leaves this
  browser's picker, the TUI's `/model` puts your previous model back and says why, a session
  already sitting on it refuses its next message until you switch — every message, skills and
  prompt templates included, and a turn nobody typed is stopped before the request leaves — and no
  subagent or team member can be given it. It is hidden from `agent_models`, and these texts an
  agent reads never name it: Delegate's routing, the spec writer's, the alignment reviewer's
  (its instructions, its `review` result and the review record as the agent reads it back), and a
  team's defaults for its coordinator, monitor and members' kinds, refusals and failover notices
  included (§chat.mode-menu/delegate-teams). A spawn or team member given it anyway, a model the
  chat remembered from before you turned it off included, is refused, whether the pick was
  explicit, agentType-defined or inherited from the parent. The refusal is the policy's sentence
  ("{model} is disabled everywhere by user settings. Choose another model; agent_models lists the
  allowed ones.", or the provider's or backend's) followed by the rule "If the user named this
  model, it is turned off: search agent_models again with the name the user gave (it lists only
  allowed models).", which a main chat reads as `agent_ops models`.
- **Subagents** — may a worker be given it, out of the models that are still enabled. A model can
  be yours to drive by hand and out of bounds for workers.

Enabled covers Subagents: turning a model off turns it off for workers too, and its Subagents
switch greys out **holding the position you left it in** — turning the model back on returns the
preference rather than a default. Nothing here picks another model for you, with one exception:
when a model you named is refused because it is turned off and that lookup finds exactly one
allowed model matching the name you gave, the agent starts the work on it and tells you which
copy it used; when it finds several or none, it asks you, listing only allowed models. A
profile's own routing keeps its rule: its listed fallback, else it asks you. A running chat isn't
told when you save a change here; it finds out at a refusal. A session on a
model that was turned off says so and waits; a fallback would spend a turn on a model you didn't
choose, and the transcript wouldn't say so.

The screen is one table with three columns — Model, Enabled, Subagents — over a search field. Rows
are providers, collapsed, with a count that answers the question the group asks (`6 of 9 on`, or
`Off · 9 models`); opening one lists its models behind a single guide rule, one line each, the id
alone (a Fireworks model: its name) and the full `provider/id` ref in `title`. A model's line also holds
its **Instructions** button, which opens 2 text boxes under that row, and says which of the 2 has text
(§app.settings-dialog/model-instructions). Depth is the rule's job, not the indent's, and the
provider is on the group head, so a model row never repeats it — a list that says `openai/gpt-5.2`
on every row of the `openai` group is a list you read twice to learn nothing. Searching matches
provider names and full refs, and opens what it found: answering a query with a collapsed count is
answering a different question. Every row is at least 44px and every switch carries its own
accessible name (`Enable openai/gpt-5.2`, `Allow subagents to use openai/gpt-5.2`), because the
column header is a word in a grid and not a label a screen reader can reach from the control.
A provider group head also carries the **At once** field after its switches, how many of that
provider's requests may run at once on this device (§app.provider-limits/setting); model rows have none.

A provider is a group head: its switches stand on its row, open or closed, and cover every model under it, and while it is off its models' own switches grey out, a line under it saying why. Turning a provider off removes
its models' own entries from that dimension: the provider covers them, and turning it back on
returns every model allowed, which is what the list showed. `claude-code` is a provider of its own
with no model rows: one switch over every Claude Code worker, its default model included, because
its models are the CLI's rather than pi's. A provider named in the policy that this machine has no
credentials for is listed too, with `No models on this machine` where the count goes — a rule you
can't see is a rule you can't undo. The Ollama Cloud group also holds the line about the server's last check
of its model list, with **Check Now** (§app.model-levels/settings-line), and a model that check
added in the last week carries a **New** mark on its row (§app.model-levels/new-models). The
Fireworks group also names the models this key is refused, each with Fireworks' reason and no switch
(§app.fireworks-provider/settings-group).

A switch doesn't write on its own. Every move is staged, and the dialog's **Save Changes** writes
the whole policy — one save for every provider and model you moved, never one per switch — while
its **Cancel** discards every staged switch and closes the dialog
(§app.settings-dialog/save-bar). The file is read per spawn and per turn, so a staged switch
refuses nothing until it's saved, and this browser's model picker follows the saved policy the
moment the save lands. Save reads the policy again first and applies only the entries you changed
on top of it, so an entry the TUI or a peer's sync wrote while the form was open is kept, never
reverted. A failed save keeps every switch where you put it and says so in an error banner:
**Couldn't save the model policy.** {reason}. "Your saved policy is unchanged." The models'
instructions are staged, saved and discarded beside the switches, in a file of their own
(§app.settings-dialog/model-instructions).

While the model list or the policy loads, the panel shows skeleton rows. If the policy can't be
read, an error banner offers Retry and touches nothing.

## §app.settings-dialog/model-instructions — Instructions per model

Each model row in Settings → Models can hold two texts of the user's own: **Main chat**, given to
the chats they start and talk to on that model, and **Workers**, given to the subagents and team
members that run on it. Each is optional and at most 8,000 characters, and an empty one adds nothing: a chat or worker
whose model has no text for it is told exactly what it would be told without this setting. A text of
only spaces or line breaks counts as empty: nothing is saved and nothing is added.

The texts belong to one provider and model, the row's `provider/id`. The same model through 2
providers is 2 rows, each with its own texts, and a thinking level has none of its own.

**On the screen**

- Each model row has an **Instructions** button (its accessible name: `Instructions for
  openai/gpt-5.2`). It opens 2 text boxes under the row, labelled Main chat and
  Workers, whose accessible names add the model (`Main chat instructions for openai/gpt-5.2`), a
  Fireworks model by its readable name (§app.fireworks-provider/names). A box
  that holds text shows its count, "{n} / 8,000"; an empty one shows none.
- A row that has text says which, **Main chat**, **Workers** or both, without being opened. While its
  boxes are closed, a row with unsaved text also shows the usual **Changed** mark.
- Provider rows and the `claude-code` workers row have no button.
- The button works while its model or provider is switched off too; the texts are used once it is on again.
- Edits are staged like the switches (§app.settings-dialog/models): Save Changes writes them and
  Cancel discards them. Save reads the saved texts again first and applies only the ones you
  changed, so a text another device's sync wrote while the form was open is kept. A text over 8,000
  characters is red with one sentence under its box, and Save waits, the footer saying "Model
  instructions: " and the same sentence.
- If the saved texts can't be loaded, an error banner says so and the boxes are off until they load. The
  switches still work and save.
- A chat in Create can propose new text on a settings card, and it is saved when the person presses
  Apply (§chat.create-mode/settings-cards).

**Who gets which text**

| Who | Text |
|---|---|
| Every chat the user starts and talks to, whatever its provider: ordinary chats, a project's coding sessions, forks, scheduled sessions and chats the Overseer starts included | Main chat |
| Every worker, whichever chat started it but a check chat: subagents, forked workers, team members, a team's coordinator and monitor, Claude Code workers | Workers |
| Sova's own chats: the merge thread and its reviewers, a release's chat, the Setup chat and the other project setup playbooks, the public links setup chat, the Transport agent's chat (it prepares a device for a chat being moved), the connection agent's chat (it sets up a remote machine), the Overseer, project overseers, the Project Assistant, hand-off sessions, a Lookbook's sessions | neither |
| An extension's check chat and its helpers, which follow only the extension's instructions (§app.extensions/check-chats) | neither |
| One-off jobs: titles, summaries, memory, Decisions | neither |

- A worker started by one of Sova's own chats gets the Workers text.
- Sova tells its own chats apart by a mark that lasts, also when they are reopened after a restart.
- A fork is what the chat it came from is: a fork of an ordinary chat gets the Main chat text, and a
  fork of one of Sova's own chats is left out too.
- A Setup chat, or another project setup playbook's chat, started before this setting existed has no
  such mark: Sova recognises it, and marks a fork of it, from the records on the computer it runs on. One
  whose records are gone, or that was moved or copied to another computer, counts as an ordinary chat
  there. So does a fork of one, or of a Transport agent's chat, made before this setting existed. A
  chat with the mark is left out on every computer.
- The side helpers behind Explain and a compact hand-off copy their parent chat's instructions, so
  they carry the parent's Main chat text and never a Workers text. `/btw`'s side thread
  copies its chat's instructions without the Main chat text, and gets no Workers text
  (§chat.slash-commands/btw-chat).

**Where it sits.** The text is the last section of the chat's or worker's prompt, in a block that says
it is the user's standing instruction for this model. What a provider sends after the whole prompt
still follows it: the memory view in a Claude Code chat with memory on, and the tool reference an
Antigravity chat starts with. The chat's Context tab lists it as **Model instructions**
(§design.copy-deck/context-tab), and can cut short a text that holds its own closing tag line; the model
still gets all of it. It replaces nothing: Sova's own
instructions, the chat's modes, the project's instruction files, the instructions a worker's chat gave
it, and the user's own `APPEND_SYSTEM.md` are still there, also for a worker given no instructions
of its own.

**When it applies**

- **An open chat** takes a saved edit at its next turn, whoever starts that turn: the user, a worker
  reporting back, a wake nudge or a schedule. Switching the chat to another model works the same way:
  its next turn carries only the new model's text. No reload or restart is needed.
- **Never mid-turn.** A turn keeps the text it started with to its end, in every request it makes
  (§chat.mode-menu/prompt-holds-across-turn-starters), whatever is saved meanwhile.
- **A worker** takes the text when it starts, and again when it is resumed: the text saved then for
  the model it runs on, once, never added to the earlier one. Until then it
  keeps what it started with, also when it is opened again after an idle stop or a Sova restart. A
  worker started with no model at all gets no text.

- §app.settings-dialog/model-instructions-cost — Instructions per model: what an edit costs an open chat
- §app.settings-dialog/model-instructions-file — Instructions per model: the saved file

## §app.settings-dialog/model-instructions-cost — Instructions per model: what an edit costs an open chat

An open chat takes a changed text at its next turn (§app.settings-dialog/model-instructions). What it is sent
again then depends on its model:

- On a model that takes one prompt, its next message is sent with the whole conversation uncached,
  once; a Claude Code chat also restarts its CLI (§app.worker-restore/claude-bridge-restart).
- On a model that accepts instruction changes mid-conversation, and in an Antigravity chat, only the
  new instructions are added. The one exception is on such a model, never on Antigravity: when wakes
  start several plain replies in a row after an edit, each may send the exchange before it again, and
  the user's next message does so a last time. The main prompt isn't sent again.

## §app.settings-dialog/model-instructions-file — Instructions per model: the saved file

The texts of §app.settings-dialog/model-instructions are kept with Sova's other settings on this
computer, apart from the model policy, and sync to linked computers with the Settings category
(§mesh.sync/categories). A text saved for a model that later leaves the list is kept, does nothing,
and applies again if the model returns.

**When the saved file can't be used,** no chat or worker is held up: each runs without the texts.

- **Damaged:** the next time Settings or a settings card reads or saves the texts, the file is kept
  aside beside its old place and the texts start empty. A chat's own read never moves it.
- **Can't be read, saved by a newer Sova, or damaged and impossible to keep aside:** the file is left
  alone and nothing is saved over it. Settings says the texts couldn't be loaded and keeps the boxes
  off; a save or a settings card refused because of it gives the reason.
- **Only some entries unusable** (an edit by hand): those are left out and the rest is used. The next
  save keeps a copy of the file as it was first.

## §app.settings-dialog/modes — Worker rows

There is no Modes, Teams or Subagents tab: Delegate routing, the spec writer and the standing team
roles are edited only in the **Models** part of a profile's editor in **Profiles**
(§app.settings-dialog/profile-editor), and a chat's major and minor modes are chosen in its mode
menu. No settings screen edits a legacy file.

The Models part edits each profile's helpers (§chat.subagent-profiles/settings): Delegate routing,
team roles and thresholds, and spec writer (no default model for members: they follow their work kinds,
§teams.defaults/member-kinds). The worker-row rules below apply
there; the chat's profile resolves the routing, not a global editor (§chat.subagent-profiles/resolution).

Delegate routes four kinds of work, in this order: **Planning & specs** (non-editing design,
including any investigation that feeds one), **Investigation** (focused read-only research or
diagnosis), **Routine implementation** (mechanical, low-risk) and **Complex implementation**
(ambiguous, cross-cutting, high-risk). Each is a `fieldset` named by its work kind with one
worker row and an optional **Fallback** row; while a fallback is set the first row is labelled
**Primary**. A row is three native selects: Backend (`pi`, `Claude Code`), Model and Effort.
Where they sit and how they are labelled is §chat.subagent-profiles/editor-rows.

- **Choices, not free text.** Models come from what each backend offers
  (`GET /api/settings/delegate/options`: pi's credentialed models with the thinking levels each
  supports; for Claude Code, Sova's Claude catalog with each model's efforts,
  §app.claude-code-provider/catalog). Effort lists what the chosen model takes. A model option reads
  its name (a Claude model's catalog name, "Opus 5.5"), with its id in the option's `title`.
- **Nothing is picked for you.** Changing the backend blanks the model and the effort; changing the
  model keeps the effort only when the new model takes it. A blank row can't be saved.
- **A stored pick is always shown.** When discovery doesn't list it, it stays in the select with
  "— not offered" (the backend answered without it; the row says so in error ink) or "— not
  verified" (the backend couldn't answer, or its answer isn't proof; muted). Couldn't-answer is
  never read as gone: its rows say "Not verified: {backend} couldn't list its models.", and
  saves still go through, with one "not verified" note per backend naming every slot on it.
  A failed options request has a warning and Check Again; a successful response that cannot list
  one backend leaves that uncertainty in its rows and save notes.
- **A Claude Code model is judged by Sova's catalog**, never by the CLI's list. A catalog model is
  offered; an old id (`opus[1m]`, §app.claude-code-provider/legacy-ids) reads as the catalog model
  it means, and the next save writes that model's id. A shape-valid Claude Code id the catalog
  doesn't know (no `/`, no leading `-`, no whitespace) reads "— not verified" in the select and,
  under its row, muted: "Not verified: {model} is not in Sova's Claude catalog. It will still be
  used." — the same soft state Delegate routes it by. Only a shape-invalid Claude id, or a pi model
  its registry doesn't list, is "not offered". The server's save check reads such a row the same
  way: never refused for not being in the catalog, saved with that note.
- **Efforts.** A model's effort list is what its backend reported, cut to what the backend
  accepts; a model reporting none usable (no list, an empty one, or only efforts the backend
  refuses) takes every effort the backend accepts — the same rule Delegate routes by.
- **Claude Code provider models (pi) are per session.** `claude-code-cli/*` models exist only in
  sessions started with that provider on, so the server lists what its own runtime holds and
  reads a missing one as "not verified", never "not offered".
- **The policy is shown, not enforced here.** A model Settings → Models keeps from subagents reads
  "— off for subagents" and warns under its row; spawn enforces the policy, and Delegate uses that
  profile's fallback, or asks. What you see names the model in full: this warning, Sova's notice
  when a chat moves off a route's primary, and the reviewer's status on an alignment card. A
  fallback turned off while its primary runs gets no notice in the chat: this warning is where
  you learn it. What the agent reads never names a model the policy turned off: a fallback that
  is turned off reads to it as no fallback, and a primary that is turned off as "the primary is
  turned off in the user's model settings", with no model and no spawn arguments for it
  (§chat.mode-menu/delegate-teams). A model that isn't offered, isn't verified or doesn't take the
  effort is still named to the agent, with its reason.
- **Fallback** is added and removed per route, on its head line: **Add Fallback** adds a second
  row, starting blank on the primary's backend; **Remove Fallback** takes it away. What
  happens without one is said once, as the section's lede, never under each row: "Without a
  fallback, the agent asks you which model to use when a route's primary can't run." A fallback
  identical to its primary is refused.
- **Saving** is explicit — the dialog's Save Changes and Cancel
  (§app.settings-dialog/save-bar) — because a subagent setup is one coherent choice, not a save
  per worker row. Save waits for every chosen row to have a model and an effort, valid team
  thresholds and names, and for no fallback to be its own primary; the footer names the profile
  and missing section. There is no Delegate or Teams Reset to Defaults button.
- **Unsaved edits are kept, and never dropped silently.** The draft lives outside the tab
  (`src/lib/subagent-profiles-draft.ts`), so switching tabs keeps it. Closing over unsaved edits
  returns to Profiles and holds with **Your Profiles changes aren't saved.** "Save them, or
  discard them and close." [Keep Editing] [Discard and Close]. A closed dialog forgets the draft;
  reopening starts from what's saved. The save replaces the whole library; a changed device
  default is written separately, and a failure after the library save says its reason, then "Your
  other changes were saved." (§app.settings-dialog/save-bar). The server
  refuses a **changed** row its backend answered it can't run (model not offered — for Claude Code,
  only a shape-invalid id — or effort not taken) and names it; a row that can't be checked, or that
  the policy refuses, saves with a warn banner "Saved, with notes." A row left as it was stored
  never blocks a save.

The library is `<agent dir>/subagent-profiles.json`, shared with pi in the terminal. A saved edit
reaches every chat on that profile from its next turn or team action; running workers and the
main model keep their models. `<agent dir>/subagent-profiles-default.json` is this device's own
choice, written when this computer's default profile is chosen (§chat.profiles/default), and never syncs. Legacy `mode-delegate.json`, `mode-spec.json` and `team-defaults.json`
remain only as the fallback of a malformed library, not as second editors; nothing seeds from them
now (§chat.subagent-profiles/no-seeding).

Built-in legacy Delegate values, used when those files are read and name none, each the catalog's current model of its family
(§app.claude-code-provider/catalog): Planning & specs Claude Code `claude-fable-5-2` (Fable 5.2)
medium, fallback `claude-opus-5-6` (Opus 5.6) high; Investigation `claude-opus-5-6` low; Routine
`claude-opus-5-6` low; Complex `claude-opus-5-6` medium; no fallbacks but Planning's.

## §app.settings-dialog/summaries — Summaries

The seventh tab: which model writes the summary line under each session's title
(§app.session-list/content-rules, "Row line 2"), as the `topic-outline` extension's chain — a
**Primary** and an optional **Fallback**, each a row of two native selects, Backend (`Claude Code`,
`pi`) and Model, laid out like a Delegate row without Effort. The same chain writes the merge queue's branch
summaries (§app.merge-queue/branch-summary), and a line in the section says so: "This model also
writes the merge queue's branch summaries."; a saved change applies to the next branch summary
written. The chain is not a list you edit
here: a primary and a fallback are the choices that matter, and timeouts and budgets stay in the
file.

The file is `topic-outline.json` in the server's agent dir (`~/.pi/agent`, or the dir
`PI_CODING_AGENT_DIR` names; shown in the footnote), shared with pi in the terminal. The
topic-outline extension reads the same agent dir that its server and pi run with, so a test
server with an agent dir of its own never reads or follows the user's file. The TUI and every runtime read it once per session, at session start, so **a change
applies to sessions started afterwards, here and in the terminal**, and the panel says so. A
missing file, or one naming no usable summarizer, reads as the extension's built-in chain —
pi `ollama-cloud/deepseek-v4.1-flash`, then Claude Code `claude-sonnet-5-6` (Sonnet 5.6) — and, while nothing is staged,
a line under the Primary row says "These are the built-in models."; Reset to Defaults is in the section's heading.

- **Choices, not free text.** Model lists are Delegate's (`GET /api/settings/delegate/options`),
  without Antigravity models, which never take background jobs; the server refuses a save naming one
  (§app.antigravity-provider/no-background-jobs). This holds for Session titles' rows below too.
  A stored pick the list omits stays in the select, "— not verified" (the backend couldn't
  answer; a Claude Code id not in Sova's catalog; a pi provider whose models exist per session) or
  "— not offered" (a pi model the registry doesn't list).
- **The policy is shown.** A summarizer obeys only the model policy's global switch (Settings →
  Models "Enabled"): a model turned off there is skipped at the call and the next in line
  summarizes. Such a model reads "— turned off" in the select and warns under its row. The
  Subagents switch does not apply — a summarizer is not a worker — so a model that is only off
  for subagents is not marked.
- **Picks wait for Save** (§app.settings-dialog/save-bar). Every pick is staged; nothing is
  written until the dialog's **Save Changes**. Changing a backend blanks its model; turning
  Fallback on adds a blank row on the primary's backend; turning it off stages a one-model chain.
  **Reset to Defaults**, a small button in the section heading, fills in the built-in chain and
  saves nothing; it is disabled while the rows already show it.
- **Save waits for a complete chain.** Save Changes stays disabled while a row has no model
  ("Choose a model." under it) or the fallback is the primary ("Same as the primary. Choose
  another model, or no fallback."), and the server refuses the same pair too.
- **Save re-reads the file first.** The staged chain is rebased onto a fresh read: a slot you
  didn't touch takes whatever the file holds now (a change made in the terminal meanwhile), and a
  slot you did keeps your pick. If the result is what the file already holds, nothing is written.
  A kept draft is rebased the same way whenever the tab reloads the file.
- **A failed save keeps the draft.** The staged rows stay, and an error banner — "Couldn't save
  the summary model." — gives the reason and says the saved choice is unchanged.
- **Only the chain is written.** The server re-reads the file and writes it back atomically with
  every other key as it was; a summarizer kept (same backend and model, in either slot) keeps its
  own timeout, budget and any other field. A file listing more than two usable summarizers says
  so in a banner — the extras still run, and a save here keeps only the two shown. A file that
  exists but isn't a JSON object is never overwritten: an error banner quotes why, sessions run
  the built-in chain, and the selects and Save are disabled until it is fixed.

**Session titles**, the tab's second section, below the summary line: whether and with which
model Sova names sessions itself (§app.session-list/auto-titles). It is Sova's own file,
`<state root>/session-titles-settings.json` (`~/.pi/agent/sova/`, shown in the footnote), never
`topic-outline.json`: nothing outside Sova reads it, each host has its own, and a save applies to
the sweep's next run.

- **A switch, "Name sessions automatically", on by default** (a file that says `enabled: false`
  keeps it off). Its hint says what it does: each session is named once, from its summary line,
  after it has been quiet for the time below, and a title you or the Overseer set is never
  changed. Off, no background call is made; the section heads' Name sessions button works either
  way.
- **Timing, two whole-minute fields**, Teams' number fields: "Check every (minutes)" (default 5,
  1–1440; hint "How often the sweep looks for sessions to name.") and "After quiet for (minutes)"
  (default 5, 0–1440; hint "A session is named once nothing was written in it for this long.").
  A value outside its range, or not a whole number, is red, its sentence under the hint
  ("Minutes between checks must be a whole number from 1 to 1,440.") and holds Save.
- **Primary and an optional Fallback**, each the Delegate row — Backend, Model, Effort
  (`WorkerSlotRow`), with that row's model lists and its "not offered" and "not verified" notes,
  but without Delegate's "off for subagents" marks (a title model is not a worker) — and the same
  Fallback switch as the summary line's; with it off, "No fallback: when the primary can't run,
  sessions keep their titles until it can." The defaults are pi
  `ollama-cloud/deepseek-v4.1-flash` at effort `off`, then Claude Code `claude-sonnet-5-6` (Sonnet 5.6) at effort `low`.
  **Reset to Defaults** in the section heading fills them in, with the switch and timing, and
  saves nothing; it is disabled while the form already shows them.
- **When neither saved model can run**, a warning banner says so with each row's reason
  ("not in pi's model registry", "no key for {provider}", "the Claude Code CLI isn't installed or
  doesn't answer", "turned off in Settings → Models", from `GET`'s `unusable`): "Neither title
  model can run right now." then "Primary: {reason}." and "Fallback: {reason}.". Saving is still
  allowed.
- **Picks wait for Save** (§app.settings-dialog/save-bar), as "Session titles" in the footer.
  Save waits for a complete form (both minute fields valid, every row has a model and an effort,
  the fallback is not the primary; the footer names the first, e.g. "Session titles: Choose a
  primary model."), and the server refuses it (400) in the same words. A failed save keeps
  the draft under "Couldn't save the session title settings.", with the reason.
- **The file.** Read tolerantly (a missing or broken file, or a field in it that doesn't parse,
  reads as that field's default), written whole and atomically on Save.
- **Shorten long titles**, a one-shot at the end of the section, outside the saved form: one row,
  "Long titles", with the button "Shorten Long Titles" at its end and, under its name, a line from a dry run of
  `POST /api/sessions/shorten-titles` (§app.session-list/auto-titles): "{n} titles are longer
  than 36 characters." ("1 title is", "No title is longer than 36 characters." and the button
  disabled at 0), then "Renames automatic, Overseer and older titles with the saved models.
  Titles you typed are never changed." A press runs it with the saved models (not the staged
  ones; nothing waits for Save); while it runs the button is disabled, `aria-busy`, and reads
  "Shortening {n} titles…". After it the line says "Shortened {k} of {n} titles." with "{m}
  couldn't be shortened." when some failed, and the count is read again. A failed call says
  "Couldn't shorten the titles." with the reason, and nothing was changed by it beyond the titles
  already written.

## §app.settings-dialog/memory — Memory

A tab whose place in the rail is the screen list's (§app/settings-dialog): which model writes memory's summaries (§chat.memory/summarizer), in
`<agent dir>/mode-memory.json` (`GET`/`PUT /api/settings/memory`). Its heading, **Summarizer**, has
the "How memory works" `?` beside it (§chat.memory/help); an intro says that with memory on a small
model summarizes each message into lines the chat's model works from, and that a change applies
from each chat's next summary.

- **Primary and an optional Fallback**, each the Delegate row — Backend, Model, Effort
  (`WorkerSlotRow`), its model lists from `GET /api/settings/memory/options` with that row's
  "not offered" and "not verified" notes, but without the "off for subagents" marks (a summarizer
  is not a worker; a model turned off in Settings → Models still says so) — and the Fallback
  switch; with it off, "No fallback: when the primary can't run, summaries wait until it can."
  The default is Claude Code `claude-haiku-5-5` (Haiku 5.5) at effort `low`, no fallback;
  **Reset to Defaults** in the section heading fills it in and saves nothing, disabled while the
  form already shows it.
- **Picks wait for Save** (§app.settings-dialog/save-bar), as "Memory" in the footer. Save waits
  for a model and an effort in every row and a fallback that isn't the primary ("Memory needs a
  primary model.", …). A failed save keeps the draft under "Couldn't save the memory settings."
  with the reason; a save the server notes (an unverified or turned-off model) says "Saved, with
  notes." and lists them.
- A failed read says "Couldn't load the memory settings." with Try Again; a failed check of the
  offered models says "Couldn't check which models are offered." with Check Again, the saved
  choices marked not verified.
- **Summary size**, its own heading after the summarizer with its own **Reset to Defaults**
  (filling in both types' defaults, saving nothing, disabled while the form already shows them):
  one select per type, the size every chat of that type and the overseers use
  (§chat.memory/settings). **UniiChat** offers 8–16 KB, 16–32 KB, 32–64 KB, 64–128 KB and
  128–256 KB (the range its view keeps, "64–128 KB" for 128; 64–128 KB by default); **Zoomable
  compaction** offers 16, 32, 64, 128 and 256 KB (32 KB by default); a stored size off the list is
  its own option, and each type's default option says "(default)". Under UniiChat's: "How much
  summary the model reads each message. Bigger keeps more of the chat in fine detail but costs more
  each message ({the selected range} is about {its tokens at about 4 bytes a token, e.g. 16,000–32,000}
  tokens); smaller merges older lines sooner and leans on the model opening them." Under Zoomable
  compaction's: "How much a compaction keeps. Bigger keeps more detail, but the next compaction
  comes sooner." Under both: "Applies from each chat's next message (UniiChat) or next compaction.
  Nothing is deleted: making it bigger keeps finer detail from now on, and older lines stay
  merged." The sizes wait for Save with the summarizer, in the same "Memory" draft.
- The default memory type new chats start from is `mode.json`'s (§chat.mode-menu/memory-panel); a
  save here keeps it. The mode menu no longer saves it, so the footnote under the file's path says
  only where it is stored ("Stored in ~/….json.").

## §app.settings-dialog/themes — Themes

The sixteenth tab. At its top, **Appearance** offers Light, Dark and Auto, three cards side by
side (one under another on a narrow panel): Light always wears your light theme, Dark your dark theme, and Auto the
light one while the device's system setting is light and the dark one while it is dark (no
preference reads as dark), switching the moment that setting changes, with no reload. Below it,
every theme the app can find — the ones shipped with it and the ones you dropped in yourself — is
split by base into two lists, **Dark theme** first and **Light theme** under it, each a
radiogroup of **cards in a grid**: a dark theme is listed only under Dark theme, a light one only
under Light theme. The order never moves: Dark theme comes first in every mode, Auto's switches
included, because Dark is the default most people wear and lists that swap under your hand are
harder to learn. A list's heading carries a note saying when it shows: `Showing now` on the list
the window is wearing, and on the other `Shows in Light mode` or `Shows in Dark mode`, or under
Auto `Shows while your system is light` or `Shows while your system is dark`. The grid follows
the panel's width: 3 cards across at the unfolded panel, 2 in the folded sheet, so the 14 shipped
dark themes are 5 rows rather than 14 and the footer is a screen away instead of a page. Arrow
keys move the choice within a list the way they do in the rail, across its grid: Left and Right
step one card and wrap, Up and Down step one row and stop at the top and bottom edges, Home and
End go to the list's first and last card. Each list is its own tab stop, its checked card (its
first usable card when none is checked), and an arrow never leaves the list it is in. The column
count is read off the rendered cards, never restated from the stylesheet, so any panel width
agrees with itself.

A card is the preview. It carries the theme's name, a meta line reading its base and where it
came from (`Dark base · Built-in`, `Light base · User`), a strip of 5 swatches painted in the
theme's own `bg`, `surface`, `accent`, `status-error`, and `ink`, and the sample `Aa 0x1F` set
in the faces that theme **would actually render in** — `Aa` in the body face, `0x1F` in the mono
face, each being the Typography pick below if there is one, else the theme's own, else the
default. A sample in a face the page wouldn't show is a preview of nothing. Both the swatches and
the sample render values out of a file the user may never
have chosen, which is why those values are checked when the file is read rather than when a
theme is applied (§design/ground-rules): by the time a card draws, there is nothing left to sanitize. A user file that took a built-in's id says so — `Dark base · User · replaces
the built-in` — because a Dracula that isn't ours is the one surprise this folder can spring, and
the card is where it should be legible rather than in a log. Every user card carries its file's full
path in `title`. The swatches are the only place in the product that paints a color the current
theme doesn't own; each is a 20px dot with a 1.5px `--color-border-strong` ring, so a swatch the
same color as the panel is still a dot.

The checked card is the tint plus a 1.5px accent edge plus a check mark in its corner: the mark
is what says "selected" in shape, because the tint and the edge alone are a color-only state.
**The checked card is the theme that list wears.** It is the list's pick; with no pick, it is
that base's built-in card, `dark` or `light`, unless a user file has taken the built-in's id
(`replaces the built-in`). That file isn't what the window wears while nothing is picked, so then
no card in the list is checked, and the window keeps the built-in look until you pick one.

**Choosing in the list that's showing applies immediately.** There is no Save and no preview
mode: the card you check is the theme the window is wearing before your finger leaves the key,
because a theme you have to commit to is a theme you can't compare. Choosing in the other list
makes that card its pick and changes nothing on screen until that list shows; to see it, switch
Appearance. The mode and both picks persist in `localStorage` under `sova:theme`, each pick's
resolved values cached beside its id, and the page's own first script puts the theme they show
on before the first frame (§design/ground-rules) — under Auto too, the system setting being read in
the same step — so a reload never flashes the other theme. Every save reads the stored choice
again and changes only its own part, the mode or one list's pick, so two tabs never erase each
other's picks; and an open tab follows a change made in another tab at once, mode and picks
alike, with no reload. A pick that can't be worn any more falls back to its own list's built-in,
`dark` or `light`, and a notice names the theme, the list that went back and why: its file isn't
there anymore (deleted or renamed), we couldn't read it, or it is now a theme of the other base.
The other list's pick stays. A browser with nothing stored starts in Dark with the built-in Dark
and Light picked; a single theme stored before there were two picks becomes its base's pick, with
the other the built-in one and the mode set to that base, so the window looks as it did.

**A theme file we can't use stays in the list.** It renders as a disabled card spanning the
whole row — a reason is a sentence and needs the width — its filename in
mono where the name would be and its reason where the meta line would be. The card can't be
checked, arrow keys step over it, and it never replaces the theme you're wearing. It sits in the
list of the base its file names, Dark theme when the file doesn't parse. A theme that vanishes
when it breaks is a theme you can't fix.

Two things go wrong, and they read differently. **A file that doesn't parse** carries the
parser's own message — "Expected double-quoted property name in JSON at position 15 (line 3
column 1)" is what tells you which brace to close. We quote it rather than rewrite it: V8 names a
line for most syntax errors and not for all, so copy of our own would be promising a position the
parser sometimes can't give. **A file that parses but holds a value we won't emit** names the key,
the value, and the shapes that would have worked — "a hex value, or one call to `rgb`, `rgba`,
`hsl`, `hsla`, `oklch`, `oklab`, `lab`, `lch`, `color-mix`, or `color`". A rejection that only
says *invalid* sends you looking for a typo in a value that hasn't got one; the fix is almost
always a spelling we don't take, so the copy names the ones we do (§design/ground-rules).

### Typography

Under the two lists, above the footer: the fonts **this browser** puts over whichever theme is on.
Two closed lists, each a native select so a phone gets its own picker — **Text**, which sets the
body and the display face together (the sidebar, messages, headings; a separate heading face is
not a choice worth a control), and **Code**, which sets the mono face (paths, ids, diffs, fenced
blocks). Every option is a face bundled with the app, so a pick is always a font that exists on
this device, offline: Inter, Source Sans 3, Atkinson Hyperlegible Next, IBM Plex Sans, and Noto
Sans for Text; JetBrains Mono, Fira Code, IBM Plex Mono, and Source Code Pro for Code. There is no
field for a font of your own — a face that isn't bundled is a face the phone hasn't got.

The first option in each list is **Theme default**, and it is the initial state: the theme's own
faces, which for every shipped theme are Inter and JetBrains Mono. Picking Inter or JetBrains
Mono explicitly is a different thing from Theme default — a theme that names some other face in
its file loses to an explicit pick and wins over Theme default. The pick is over the theme, not
part of it: switching themes keeps it, and it persists in `localStorage["sova:typography"]`
as catalogue ids (§design/ground-rules). **Use Theme Fonts** takes both picks off and is disabled while there are
none; `?theme=default` takes them off too.

**Text size**, under the two lists: a list of Small, Medium and Large, Medium
the default. It scales every size on the page over whichever theme is on, a theme's own sizes
included, applies as you pick, and persists in `localStorage` under `sova:text-size`. Like the
fonts, it is one choice for both picks and survives every theme switch, Auto's included; it is
not part of Use Theme Fonts, and `?theme=default` puts it back to Medium.

**Fonts and size are safe across open tabs, like the theme.** Each save changes only its own
choice — the Text font, the Code font, or the size — read fresh from storage, so a tab opened
earlier never erases a pick made since in another; and every other open tab follows a font or
size change at once, with no reload, the panel's controls included.

It applies as you pick, like the theme. The preview under the two lists — a heading, two lines
of prose, and a two-line mono block whose lines are the same length so a column that stopped
aligning is visible — inherits the page's own faces rather than rendering the option, so it can
never show a font the page wouldn't. When a pick is on, one line under the preview names both
faces. IBM Plex Mono is the one static family in the catalogue: its hint says that medium and
display text render one step heavier (the scale's 530 and 640 resolve to its 600 and 700).

The footer names the folder — `~/.pi/agent/sova/themes/` in mono — and carries a Refresh
action. The list is fetched when the dialog opens and re-fetched every 2s while this tab is
visible, so a file you save in another window appears without a click; Refresh is there for the
moment you don't want to wait 2 seconds, and for the case where the watch is the thing that's
broken. Polling stops when the tab loses focus or the dialog closes.

While the list loads, the panel shows skeleton rows. If the folder can't be read, an error banner
offers Retry and the built-in themes list anyway — the app's own themes don't depend on it.

## §app.settings-dialog/alignment — Alignment

A tab whose place in the rail is the screen list's (§app/settings-dialog), and the align mode's settings (§chat/alignment). It opens with one line:
"How the align mode plans with you." Its sections follow, drawn by the Settings kit
(§design.forms/settings-pages), staged and saved with the dialog's Save Changes like every gated form
(§app.settings-dialog/save-bar):

- **Plan choices**:
  - **Eagerness**, a choice of two cards, each its name over a one-line description
    (§chat.alignment/eagerness): **Eager** "Opens an alignment card for any request that implies
    work, and leans toward asking first.", **Careful** "Opens one when you want something changed;
    questions get their answer in chat." A file with no saved Eagerness shows as Eager. Under it the
    hint "Either way, nothing is built until you confirm a card. Reaches open chats at their next
    message."
  - **Writing style**, three cards drawn the same way: **Project manager** "Screens, wording and
    behaviour only; no code. Technical detail folded into notes.", **Simplified** "Short sentences
    in everyday words, fewer items.", **Technical** "Files, code and technical trade-offs in the
    plan." A saved `default` shows as Technical. Under it the hint "Reaches open chats at their next
    message."
  - **Visuals**, one switch, "Draw when it helps", with the hint "The align mode draws a wireframe or
    a flow on the alignment card when a picture explains faster than words. Applies to sessions you
    start after saving."
- **Adversarial review**, one switch, "Adversarial review", with no chip, and today's line, ending
  in when it applies: "In align sessions, a read-only reviewer checks the plan and the diff of risky
  work, at most once each per alignment. Applies to sessions you start after saving."
  (§chat.alignment-review/flag)
- **Connected settings**, one line: "A profile can set its own eagerness, writing style and visuals
  (Settings → Profiles, its Models part)."
- Last, with no heading, one button, **Reset Alignment to Defaults**, which puts Plan choices
  (Eagerness, Writing style and Draw when it helps, not Adversarial review) back to their defaults in
  the draft; Save Changes writes them, as any edit. It is off while all three already hold their
  defaults, with nothing half typed.

Eagerness, Style and Visuals are stored in `<agent dir>/mode-align.json`
(§chat.alignment/settings-file), Review in Sova's settings; one Save writes each that changed. A
failure keeps the form's draft and shows the save-failed banner at its end; when one of the two
was written and the other wasn't, the banner says the reason then "Your other changes were saved." and what
was written no longer shows as changed. The defaults are Eager, Project manager, Visuals off and
Review off.

## §app.settings-dialog/profiles — Profiles

A tab whose place in the rail is the screen list's (§app/settings-dialog), and the one place profiles are listed and edited: every profile a chat in
the open session's folder can use (§chat.profiles/joined), both parts. It replaces the Subagents tab,
which this Sova no longer has (§chat.subagent-profiles/settings). The tab is a list beside an editor:
the list on the left, the picked profile's editor on the right (§app.settings-dialog/profile-editor);
the list stays in view beside a long editor, and scrolls by itself, fading at its end, when it is the
longer one; on a narrow panel (under 480px of the tab's width) the editor sits under the list.

- **The list** starts with **New Profile**, then three groups: **Yours**, **This project ({name})**,
  and **Built in**, which holds the built-in profiles whose account is connected here and that no
  profile of yours takes the place of (§chat.subagent-profiles/builtins,
  §chat.subagent-profiles/shadowing), and any profile file Sova ships (it ships none); with none of
  those, and no problem to show, there is no Built in heading. There is no Off
  (§chat.subagent-profiles/off). The system profiles are never listed. Each row is the profile's name
  over its footprint ("Opus 5.5 + GPT-6.2 Sol", §chat.profiles/joined): its models only, never its
  modes (delegate, align, spec) or tools (Edit files, say), and no source badge, since the group a row sits under says
  where it comes from. A built-in one you have edited keeps its place under Built in, with a
  **Yours** chip (§chat.subagent-profiles/edited-builtin). The default row carries a **Default** chip (this computer's default,
  §chat.profiles/default); a project profile that needs your approval (§chat.profiles/trust), one
  that reads and messages sessions say, carries **Needs approval**, gone once approved; and one
  hidden from the pickers carries **Hidden** once hidden. The row of the profile in effect for the
  chat Settings was opened for (the chat whose gear or Manage Profiles… opened it, else the chat on
  screen, on this computer) carries a **This chat** chip, in the info tone, beside Default; with no
  chat open, or a chat with no profile, no row does. Under the list, while the default isn't the
  one chosen, a muted line says why (§chat.profiles/default).
  Clicking a row opens it in the editor; the picked row is tinted. A long name or footprint wraps and
  is never cut short. Without a session folder, This project says "Open a session to see its
  project's profiles."
- **Opening.** Settings opens on the profile asked for, else the one in effect for that chat, else
  the default, else the first row. A gear or Manage Profiles… asks for the chat's profile in effect
  (§chat.subagent-profiles/menu); one that asks for an older chat's Off opens that chat's profile
  instead. Opening Settings while it is already open moves it to the tab asked for.
- **New Profile** adds a profile under Yours, named "New profile", starting from the models of the
  profile open in the editor (where it has no helpers, this computer's default's; with no default
  at all, the built-in Claude's), and opens it on its Models part. It is saved
  with the dialog's Save Changes, both halves, linked.
- **Problems.** A file that couldn't be read is its own row under its group, with a **Can't be
  read** badge, its path and the exact error, so a mistake made by hand or by an agent shows here. A
  malformed Yours file lists none of yours and is never overwritten.
- **Project profiles** are files in the project: to change one, you or an agent edit {path}
  (`{path}`: its file in the project's `.sova/profiles/` folder, else none: a project without that
  folder has no profiles of its own). Here they are read-only, with **Approve Profile** while they need it
  (§app.settings-dialog/profile-editor); the one kind of profile Sova writes here is yours.
- **The file format** is `docs/profiles.md`. Nothing here writes a project's file. **File Format**
  in the tab's foot opens it, beside where yours are stored (`session-profiles.json` and
  `subagent-profiles.json`).
- There is no line for a playbook a profile links ("Runs {title}", as the old tab had): a profile
  runs no playbook (§chat.profiles/playbook).

## §app.settings-dialog/profile-editor — A profile's editor: two parts

The editor's head is the profile's name field ("Profile name", §chat.profiles/profile-name) and, on
the right, a **Default** chip while it is this computer's default, else **Make Default**
(§chat.profiles/default), then the **This chat** chip while it is the profile in effect for the
chat Settings was opened for (§app.settings-dialog/profiles), with the line "This chat's helpers run
on this profile." under the head, and last **More**, a menu over the page, closed by Escape, a press outside
or another profile. Under the head, two tabs: **Models** and **When a Chat Starts**.

- **Models** opens first, with the **Jump to** row (Delegate, Teams, Review, Alignment,
  §chat.subagent-profiles/editor-rows) and the line "A chat can switch to these any time." Then **Set All To**
  (§app.settings-dialog/profile-set-all) and one compact row per role, in four groups: **This chat** (its own model and effort), **Delegate** (Planning,
  Investigation, Routine, Complex), **Teams** (Coordinator and Monitor; no Members row, §teams.defaults/member-kinds) and **Review** (Spec
  writer, Reviewer, the reviewer only while adversarial review is switched on), then **Alignment**
  (Eagerness, Writing style, Visuals). Folded, a role's row says its model, backend and effort, its fallback under it the same way,
  and what is wrong with a pick ("Not offered"); with no worker, why
  ("Off · no review") or "Not set". Each row expands, in place, to its controls
  (§chat.subagent-profiles/settings, §chat.subagent-profiles/editor-rows): its worker and fallback, and for the
  coordinator and monitor their instructions, thresholds and handover (its retire timeout in the Coordinator's row). A row holding something Save waits for opens itself. When
  the profile's library half is shared (§chat.profiles/joined), the part says "Also used by {name}"
  ("{name} and {name}", "{name} and {n} others") under its line, since an edit changes each. A
  profile of yours with no helpers of its own offers **Choose Helpers** and, beside it, **Open
  {default}**, which opens this computer's default profile, whose helpers a chat on it takes, at its
  Models part. Teams with no models chosen reads "Uses the chat's own model" for both roles, under
  the line "Members run on the Delegate model for their kind of work."
  (§chat.subagent-profiles/settings).
- **When a Chat Starts** opens with the line "Mode and add-ons are where a chat begins; you can
  still change them in its mode menu. Tools and powers lock at the first message." Then **Mode**
  (normal or Delegate; never Create, §chat.create-mode/per-chat-only), **Add-ons** (Align, Spec,
  Visuals; never Memory, §chat.memory/where), **Tools** (one toggle per removable capability, "on"
  kept: Shell, Edit files, Workers & teams, Web, Worktrees, Timers, MCP Servers, with the workers
  rule of §chat.profiles/enforcement), **Session powers** (Reads and
  messages sessions, and its wider powers, with their limits), **One at a time** and the first
  message, each with the rules of the file it saves to
  (§chat.profiles/model). Mode also offers **This computer's default**, and Add-ons **Use Default
  Add-Ons**, each leaving that field unset, so a chat on the profile starts with this computer's
  default mode or add-ons.
- **Saving** is the dialog's Save Changes (§app.settings-dialog/save-bar), which writes each half
  that changed through its own writer (§chat.profiles/joined); unsaved edits hold a close. A change
  to When a Chat Starts reaches new chats only; one to Models reaches every chat on that profile from
  its next turn or team action. Make Default saves with it.
- **In More, for yours:** **Duplicate**, **Delete** (disabled, with the title "Make another profile the
  default first.", on a chosen default, one made the default in this unsaved draft included; enabled
  on a default only the connected accounts give, whose delete brings
  the built-in one back and writes no default, §chat.profiles/default; a shared library half stays for the profiles still linking it,
  §chat.profiles/joined, and one in a built-in one's place stays, §chat.subagent-profiles/shadowing) and **Hide From Picker** (**Show In Picker** once hidden, saved at once).
- **A project's profile** shows every field read-only, its name included, as label and value, and a warn notice: "This
  profile is a file in the project, so an agent or you change it there." followed by what it asks
  for ("It asks to read and message sessions."), and, while it needs your approval
  (§chat.profiles/trust), **Approve Profile**, which saves at once and only from your own click;
  once approved the notice keeps its first sentence. Make Default and, in More, Hide From Picker stay offered.
- **A built-in profile** (§chat.subagent-profiles/builtins) opens straight in the editor, both
  parts editable like one of yours, Set All To included (the name field only once another change
  made it yours), with Make Default (or the Default chip), Hide From Picker and the line "Built in
  for your {account} account. Your changes make it yours." ({account}: Claude, OpenAI or Ollama
  Cloud; "Built in. Your changes make it yours." when its models name none or several). No Make It
  Yours step: Save Changes after an edit makes it yours, frozen
  (§chat.subagent-profiles/edited-builtin), in its place and still open.
- **An edited built-in one** sits under Built in with the **Yours** chip, is edited like one of
  yours, and reads "Your version of the built-in {name}. It no longer changes with Sova updates. Reset
  to Defaults brings back what Sova ships now, models and modes included." with **Reset to Defaults** in
  Delete's place (the mode menu's word too, §chat.mode-menu/reset-to-defaults):
  never refused for the default or a
  disconnected account, it waits in the draft and saves with Save Changes, and the editor moves to
  the built-in one. An unsaved copy's reset brings the built-in one back at once; a saved copy's
  shows it again only once Save Changes has saved the reset (until then neither is listed).

## §app.settings-dialog/profile-set-all — Set All To

At the top of a profile's Models part, **Set All To**, one select ("Pick a model" until used),
changes every model row of the Models part, This chat included, to the model picked, and keeps each
row's effort where the new model takes it; where it doesn't, that row's effort is left blank and
holds Save, as changing one row's model does (§app.settings-dialog/modes). It picks the model's own
backend for each row. It is an edit like any other: nothing is written until Save Changes, Cancel
undoes it, and each row can still be changed on its own afterwards. A project's profile and a
built-in one don't offer it.

## §app.settings-dialog/overseer — Overseer

The Overseer's settings (§app/overseer), stored in `<stateRoot>/overseer.json`. It's Sova-owned; the
TUI never reads it.

**One page, one Save.** No sub-tabs: the groups below stack in this order and the dialog's Save
Changes writes them all (§app.settings-dialog/save-bar). What a user reaches for often stays open;
the rest folds. A folded group is a disclosure whose head names it and says, in a few words, what is
inside. It opens itself when the reason Save waits points to a field inside it (a limit opens
Per-message limits, a quick action its row, the explorer or extra instructions Advanced;
§app.settings-dialog/overseer-checks), on the tab's mount as well as on the edit;
folding it again is the user's. Limits, Quick actions and the idea explorer each have a reset, at
the end of the group's head row, beside its name; each reads **Reset to Defaults**, fills only
the draft, and is disabled while its group already shows the defaults (as Summaries' and Session
titles' resets are). Switch labels are in sentence case, like every other Settings switch.

- **Proactivity**: Off / List Only / Brief Me, the same setting the Overseer page cycles.
- **Model and thinking**: **Model** (provider/model) and **Thinking**, clamped to the model's
  ladder. Antigravity models are not offered, and a save naming one is refused: "The Overseer
  doesn't run on Antigravity models. Pick another model." (§app.antigravity-provider/no-background-jobs). A save applies them at once when the Overseer is idle, otherwise at the end of its turn.
  They never become the default for new sessions.
- **Limits** (§app.overseer/caps), all nine, each a whole number from 0 to 1,000: its lede reads "Before acting, the Overseer checks
  these. When one is reached it stops and asks you instead. "Per message" counts restart each time
  you message it." First, full width, **Running at once**, with its hint: "How many sessions the
  Overseer started or messaged may be working at the same time. Starting a session, or messaging
  one that isn't already counted, needs a free slot; when none is free, the Overseer waits or asks
  you. Sessions you started count only once the Overseer messages them." Under the field a live
  line beside the field, "Now: 3 of 10 running.": the Overseer's running count (§app.overseer/caps), read when the
  tab mounts and every 15 s while it is open, of the number in the field (of the saved limit while
  the field doesn't hold a whole number); no line while the count can't be read. Then the other
  eight, folded as **Per-message limits**, whose head says how many differ from their defaults
  ("All at default", "2 changed from default"): **Sessions created**, **Prompts to other
  sessions**, **Sessions archived**, **Ideas explored**, **Links made**, **Organization changes**,
  **Gathering sessions started** and **Extension commands run**, each hint saying what it counts,
  "per message you send". Below that fold, outside it, under its own small sub-heading
  **Between paired chats**, **Notes each way** (its full name, in its error and its `∞`'s label,
  "Notes each way, per pairing"; §app.overseer/pairs-rules): a whole number from 1
  to 1,000, default 80, with an `∞` Unlimited button beside the box, the 44px square one a
  project's allowances use (§app.project-overseer/limits). Pressed, it greys the box out, which
  then reads "No limit"; a blank box is never Unlimited. Its hint: "How many notes each chat in a
  pairing may send the other before that direction pauses. 80 by default." A save of it reaches
  every pairing from its next note and sets no pairing's count back. **Reset to Defaults** puts
  all nine back, and this one to 80 with `∞` released. The Overseer composer's "3 of 10 running" opens
  Settings here, the panel scrolled so Limits is at its top (the dialog's title stays in view).
- **Quick actions**: the hint reads "The Quick Actions button in the Overseer's composer foot lists
  these. Picking one sends its prompt." One line per action: its label, its description (gone while the row is open), and
  **Edit**, which opens that row alone, in place (Label, Description, Prompt, whose box grows with its words up to a limit; Move Up, Move Down, Remove) and
  becomes **Done**. Several rows may be open at once; each time the screen opens every row starts
  closed, and leaving the screen (another tab, or Settings closed) closes them. **Add Quick Action**, under the list, adds a row already open, its label
  focused; at 12 actions it is disabled. **Reset to
  Defaults** puts back the two defaults, Get Things Moving and Tidy Up
  (§app.overseer/default-quick-actions).
- **Standing notes**: a textarea over `overseer-notes.md`. Its hint: "The Overseer reads these every
  turn and can add to them. They survive /clear."
- **Advanced**, folded, its head "Idea explorer, extra instructions, resume after a restart":
  - **Idea explorer**: backend, model and effort of the explorers `sova_idea explore` launches
    (§app.overseer/explorer). Default Claude Code, `claude-opus-5-6` (Opus 5.6, the catalog's
    current Opus), effort medium; `claude-opus-5` (Opus 5) is never offered; a save naming it for the explorer is refused, and a stored one reads back as the
    default.
  - **Extra instructions**: a textarea appended after the Overseer's own prompt. Its hint: "Added
    after the Overseer's own prompt. Applies from its next run." It and the standing notes reach the
    Overseer from its next run, with no `/clear` (§app.overseer/hosting).
  - **Resume interrupted sessions**: a switch, on by default, that resumes the runs a server restart
    cut off (§app.overseer/auto-resume).
- Phone notifications are not on this page: they have their own tab, **Notifications**
  (§app.notifications/settings).
- **Fresh, and only what changed.** Both files are read each time the screen mounts (each open of
  the dialog, each return to the tab); an unsaved edit kept across tabs is rebased onto that read:
  every field the user left alone shows the file's value. Save reads both files again and writes
  only the fields the user changed on top of them, so a model the Overseer's composer switched to, or
  a note `sova_note` added, while the form was open is never reverted. A file whose content would not
  change is not written.
- **Checked before Save** (§app.settings-dialog/overseer-checks): every limit a save accepts,
  with counts on the long texts, so a Save never stops halfway.
- The PUT is strict: an invalid body is refused with its reason, and a model that can't be verified
  or that the policy refuses comes back as a warning sentence.

## §app.settings-dialog/overseer-checks — Overseer: checked before Save

The Overseer form (§app.settings-dialog/overseer) checks every limit its save accepts before
anything is sent, with the same numbers the server holds (§app.overseer/caps):

- **The nine limits**: each a whole number from 0 to 1,000. A limit box keeps exactly what you
  typed, blank or half-typed included (§app.settings-dialog/number-boxes); while it holds anything
  else it is red and Save waits on "{limit} must be a whole number from 0 to 1,000.", {limit} its
  label. The running line reads the saved limit meanwhile. A number typed back to the saved value
  ("5" over a saved 5) is no change. A limit the server's settings lack is filled from its
  default, never shown blank or red.
- **Notes each way** (per pairing): a whole number from 1 to 1,000, or Unlimited while its `∞` is
  pressed. Its box keeps what you typed as the nine's do; while it holds anything else and `∞`
  isn't pressed, it is red and Save waits on "Notes each way, per pairing must be a whole number
  from 1 to 1,000." Releasing `∞` brings back the number the box held when it was pressed, if that
  number passed, else 80. A
  settings file without it, or with a value a save would refuse, reads it as 80.
- **Quick actions**: at most 12; Add Quick Action says "{n} of at most 12." beside it and is
  disabled at 12. Each needs a label and a prompt ("Quick action {n}'s label can't be empty.");
  its Label is at most 40 characters, its Description at most 120 and its Prompt at most 2,000,
  counted after trimming as the server counts them, each with its count under the box ("{n} /
  40"), red past its most.
- **Standing notes** and **Extra instructions**: at most 8,000 characters each, with a count
  "{n} / 8,000" under the hint, red past the most.
- **The idea explorer** needs a model and an effort.

While any of these fails, the box is red with its own sentence under it (the form kit's,
§design/forms; the explorer's under the Idea explorer row, and no line for the whole form), Save
waits and the footer names the first in page order (limits, quick actions, standing notes, the explorer, extra instructions), in the words of
§design.copy-deck/settings-overseer ("Overseer: Standing notes can be at most 8,000
characters."); the group holding it opens itself: a limit opens Per-message limits, a quick action
its row, the explorer or extra instructions Advanced. So the settings and the notes, two writes,
are never split by a refusal: a Save the form allowed is not refused by the server for any of
these. One case only Save can see: the notes it rebases onto what the Overseer appended meanwhile
(§app.settings-dialog/overseer) may run past 8,000 together. Save then writes neither file, and
says "The Overseer added to its standing notes while you were editing them, and together they're
over 8,000 characters, so nothing was saved. Shorten the notes, then Save Changes again." under
the notes box, which is red, and in the form's "Couldn't save the Overseer settings." banner; the
box then shows the merged text with its red count.

Both read these limits from one table (`shared/overseer-limits.ts`), and the server's strict PUT
refuses in the form's own sentence, word for word, naming the limit by its Settings label
("Sessions created must be a whole number from 0 to 1,000."), never by its field name; its other
refusals name the quick action by number ("Quick action 2's label can be at most 40
characters."), the extra instructions and the standing notes the same way
(§design.copy-deck/settings-overseer).

## §app.settings-dialog/decisions — Decisions

The settings of the opt-in classifier (§app/decisions), stored in `<stateRoot>/decisions.json`
and, for the key, `<stateRoot>/secrets/jev-key`. Sova-owned; the TUI never reads them. The tab
is named **Decisions**: it names what the features do, not a provider.

Saving is explicit, like every server-backed tab: the switches, the fallback and Folders are
staged, and the dialog's **Save Changes** writes them; the Jev key and the actions are
never part of it (§app.settings-dialog/decisions-autosave, §app.settings-dialog/save-bar).

In this order:

- **An intro and what is sent.** The intro says Sova can ask a small classifier about sessions
  for the features switched on, and that nothing is sent until Jev or a fallback model can answer. Directly under it, above every switch
  that sends anything, one sentence says what one check sends and to whom, and that the
  Overseer's own sessions are never checked (§app.decisions/privacy).
- **Jev.** A **Use Jev** switch, independent of the key, then one status line: a chip (dot and
  word — Working, Not checked, Off, No key, Rejected, Out of credit, Paused) and the fact ("Key
  ending ab12 · checked 2h ago.", "· not checked yet.", "· couldn't check it: …", "No key
  stored.", or why Jev is paused and when it tries again). Then the key: with none stored, a password
  field and **Save Key**; with one stored, **Replace Key** (the field again, with Save Key and
  Cancel) and **Remove Key** (which asks first, with Cancel). The field never shows a stored key: it has a row of its own, masked but for
  its last 4 characters ("••••••••3f9a"). A key from `SOVA_JEV_KEY` is shown as such, with no key controls. A key
  Jev rejects is not stored; the field keeps what was typed, with the reason as its one sentence
  under the box (a failed Remove Key, with no box shown, says it under the section). **Test Decisions**
  always sits in the key row — beside Replace Key and Remove Key, beside Save Key with none stored,
  on its own with a key from `SOVA_JEV_KEY`, and with Jev off — except while Remove Key asks; it is
  disabled while nothing can answer and while a change is being saved, and it tests what is saved,
  never unsaved changes. It runs one canned check with no session data and says, under
  the row, who answered and how long it took ("Answered by Haiku 4.5 in 4.1 s, after Jev was
  rate-limited."), or why nothing could.
  The Jev line reflects the test at once — Working and "checked just now" when Jev answered,
  Rejected when it refused the key — and the tab then re-reads the settings so the server's key
  status stands.
- **Fallback model.** A list of **None** (the default) or **A model**; A model shows, under it, one
  backend/model/effort row (§app.settings-dialog/modes's picker rules: choices, not free text;
  nothing picked for you; a stored pick is always shown). The server's suggestions appear as
  "Suggested:" buttons that apply one only when clicked (never an Antigravity model, whose save is
  refused, §app.antigravity-provider/no-background-jobs) — only those this machine can run (the
  backend offers the model at that effort and the policy allows it); a backend that couldn't list
  its models keeps its suggestions, a failed check shows them all, and none show while it runs. Its hint says when it answers (Jev off,
  or Jev can't) and that its provider bills it. A model row holds Save Changes until backend, model
  and effort are all chosen (None and a Suggested button are complete at once). A newly chosen
  model the server refuses stays in the row with the server's reason under it and "Your saved
  fallback model is unchanged." The server's notes on a saved fallback (not verified, off by
  policy) show in warn under the row until the next save that changes the fallback. The section ends with **Who answers**, the saved chain in words
  ("Asks Jev, then Claude Code · Haiku 4.5.", a paused provider with when it retries, or the
  unavailable sentence).
- **Features.** **Flag sessions that need you**, off by default (there is no Tag sessions switch:
  automatic tags are retired, §app.decisions/session-tags), then **Reconcile decisions**, on by
  default (§app.requirements/reconciler), then **Label your messages**, off by
  default and independent of the first (§app.message-labels/labelling). With a
  feature on while nothing can answer, the switch stays on and its hint is replaced, in warn, by
  the unavailable sentence ("Unavailable: Jev is off and no fallback model is set. Nothing is
  checked.", or Jev can't answer and why). Saving Reconcile decisions on while nothing can answer
  is quiet: the save adds no warning of its own, and the switch's line alone says so. The server's note that a feature on stays unavailable
  shows in warn under the switches, only when the switches aren't already saying so.
- **Never send.** A **Never send TUI sessions** switch (sessions started in the pi terminal) and
  a Folders textarea, one full path per line (`/…`, `~` or `~/…`). A line that isn't a full path,
  or more than 100 lines, shows the reason under the box, below its hint, and holds Save Changes
  until fixed (§app.decisions/privacy); the server's save refuses the same lines in the same words,
  both reading one rule (`shared/decision-limits.ts`). Blank and repeated lines are dropped, so
  they alone are no change. Save waits on an incomplete fallback row with the footer "Decisions:
  Choose a fallback model." or "Decisions: Choose an effort for the fallback model."
- A footnote names where the settings are stored, and that the key is stored separately, readable
  only by the user.

## §app.settings-dialog/decisions-autosave — Decisions saves with Save Changes

Settings → Decisions stages every change — Use Jev, the fallback choice and model, the Features
switch and Never send switches, and Folders — and writes them only with the dialog's **Save Changes**
(§app.settings-dialog/save-bar). Nothing is written as it is made, and leaving the
Folders box or the tab writes nothing.

- **Fresh, and only what changed.** The PUT replaces the whole file, so Save first reads the file
  again and applies only the fields you changed on top of it: a field you left alone is written
  with what the file holds then, never with the form's older copy. A kept draft is rebased the same
  way each time the tab mounts. A save that would change nothing on the file writes nothing.
- **Save waits for a complete form**: a fallback model with backend, model and effort chosen, and
  every Folders line a full path. A feature on while nothing can answer is a warning, not a hold.
- **While a save is in flight** the form's controls are disabled; Test Decisions and the Tag
  buttons wait for it, since they act on what's saved. The footer's status line says what the save
  wrote ("Saved Decisions."), and says it to screen readers too.
- **A refused save.** Nothing is written, and every unsaved change stays on screen, with
  **Couldn't save the decision settings.** {reason}. "Your saved settings are unchanged." When the
  server refused a newly chosen fallback model its backend can't run (400), that choice also shows
  the reason under its row.
- **Notes.** A save with warnings shows each one under what it is about — the fallback row, or
  the Features switches; a note that names neither shows in a "Saved, with notes." banner at the
  end of the form. The fallback's notes stay until the next save that changes the fallback; the
  others are the server's view at each save and are replaced by the next.
- **Unsaved changes are held like every Save-gated tab** (§app.settings-dialog/save-bar):
  switching tabs keeps them, and closing the dialog over them holds and asks.
- The Jev key keeps its own buttons (§app.settings-dialog/decisions), saved and removed at once;
  it is never part of the draft.

## §app.settings-dialog/save-bar — One Save in the footer, one close-hold

Every Settings tab that writes a file on the server is Save-gated: **Models**, **Profiles**
(both halves and the default), **Overseer**, **Notifications** (the **Phone Notifications** form), **Decisions**, **Summaries**, **Memory**, **Hand-off defaults**,
**Mesh** and **Alignment**, and on General the **Updates** form (§app/updates). A change on them is staged, never written as it is made. No form has a Save or
Discard button of its own: saving is the dialog's. Merge Queue (below), MCP Servers (§app.mcp/settings-tab), Extensions (§app.settings-dialog/extensions) and Keyboard (§app.keyboard/settings-tab, each change saved as it is made) are the tabs that save on their own.

- **The footer.** Left to right: a status line, then **Cancel** (ghost) and **Save Changes**
  (primary; **Saving…** while it writes) at the trailing edge, while any gated form on any tab holds
  unsaved changes; with none, only the status line and **Close**. Every tab shows the same footer,
  General, Themes and Typography included. While it saves, Save Changes keeps the keyboard focus it had and
  ignores another press; once nothing is left to save, that focus goes to Close, and focus anywhere else stays
  where it is. Folded, with unsaved changes the status line takes its own
  row and Cancel and Save Changes share the next, every button 44px tall.
- **Save Changes writes every dirty form on every tab** — the one showing, and every other, mounted
  or not. Each form writes its own file, at the same time as the others, and keeps its own rules:
  a form that rebases (Models, Overseer, Decisions, Summaries) reads its file afresh first; Mesh
  sends only what changed. A form never has two saves in flight, even across a close and reopen
  of the dialog. **Cancel** puts every form on every tab back to what's saved and closes the dialog at once,
  without asking.
- **Save waits for every dirty form to be valid.** While any is incomplete or invalid, Save
  Changes is disabled and the status line, in error, names the first such form and what it needs
  ("Profiles: Claude's Delegate rows each need a model and an effort.", "Mesh: This host needs a name."). The form's own fields
  still say it inline. A form with no unsaved changes never holds Save.
- **The status line** says, first match wins: **Saving…**; why Save waits; a failed save ("Saved
  Models; Profiles failed.", or "Profiles failed." when nothing else was written); what is unsaved
  ("Unsaved: Models, Decisions", form names in rail order); what the last save wrote ("Saved
  Models and Decisions."); an edit a screen saves on its own, not saved yet ("Unsaved: Merge Queue.
  Save it on its own screen."); else **No unsaved changes.** The outcome of a save is announced to screen readers in the
  same words.
- **A failed save keeps its draft, and only its own.** Forms that saved stay saved. The dialog goes
  to the first tab, in rail order, whose save failed — unless the one showing did — and that form
  shows its error banner at its end: what failed and that what's saved is unchanged (a save that
  landed in part says "Your other changes were saved." after the reason instead, for every form, and
  what landed no longer shows as changed, §design.forms/settings-pages). The
  failure stays until the form is
  edited, discarded or saved. After a save lands, the form is what the server answered, and it
  reads clean. A form's "Saved, with notes." banner and its "Stored in …" line stay at the form's
  end.
- **Reset to Defaults** (Summaries) is a small button in that section's heading.
  It fills the form's draft with the built-in values and saves nothing.
- **Drafts outlive their tab.** Each form's draft, its save and what its last save said are module
  state, not the panel's, so switching tabs keeps them. A closed dialog forgets every draft;
  reopening starts from what's saved.
- **Closing holds.** Esc and the scrim ask first when any gated form has unsaved
  changes: the dialog goes to the first tab, in rail order, that holds them — unless the one
  showing does — and holds the close with a warn banner above the foot: **Your {forms} changes
  aren't saved.** "Save them, or discard them and close." [Keep Editing] [Discard and Close].
  {forms} names every form with unsaved changes in rail order, joined with commas and "and"
  ("Models and Decisions"). Which forms take part is one registry the drafts join when they are
  created, so a new gated form is saved, discarded and held without the dialog naming it.
- **Mesh** stages this host's name, the sync switches, "Sync subscriptions to this host" and the
  front door; the subscriptions switch shows while the mesh is on and the form's Logins switch is.
  Save sends only the fields you changed, so a field a peer's sync wrote meanwhile stays. The name
  can't be saved blank. A save refreshes the mesh state, so the new name shows everywhere at once.
  Enter in a Mesh field does nothing: Save writes every tab's edits, and a key press in one field
  doesn't.
- **Alignment** stages its Eagerness, Writing style, Visuals and Adversarial review together
  (§app.settings-dialog/alignment); Save Changes writes the review switch to Sova's settings and the
  eagerness, style and visuals to `mode-align.json`, each a write of its own, and the status line names the form
  "Alignment" whichever of the two failed.
- **Experimental** stages its one switch, **Antigravity (Google)** (§app.antigravity-provider/switch,
  §design.copy-deck/settings-experimental), with the footer like the other forms
  (§app.settings-dialog/experimental). Save Changes writes Antigravity to Sova's settings. Its
  earlier switches are gone: **Slim tools**, because every main chat Sova hosts now gets the slim tool
  forms (§app.settings-dialog/slim-tools); **Sova runs chat modes**, because Sova runs every chat's
  modes (§chat.mode-menu/sova-runs-modes); **Team briefing** and **Hand a chat's plan to its
  workers**, because both behaviours are standard now (§app/team-briefing,
  §chat.alignment/worker-handoff); and Adversarial review moved to Alignment, while the Claude Code
  provider is no switch there, it is always on (§app.claude-code-provider/always-on). Team briefing
  keeps one normal setting, **How the coordinator briefs**, on a normal settings screen (not
  Experimental), staged with that screen's form (§app.team-briefing/mode). No save writes the old
  `team-briefing.json` or `align-worker-card.json`; an old page's save naming the retired keys is
  answered without an error, those keys dropped.
- **Merge Queue saves on its own** (§app.merge-queue/settings-save): its project-file changes are a
  commit on the project's target with a confirm of their own, and its models save as they are
  picked. Save Changes never writes them, but its gathered project-file changes join the close-hold
below: the banner names "Merge Queue" with the others, and when they are the only ones held its body
reads "Save them on their tab, or discard them and close."
- **Not gated.** General (apart from its Updates form), Themes and Typography change only this
  browser and still apply as you pick. Actions run at once and are never part of a draft: Retry,
  Try Again, Check Again, Updates' Check Now and its upgrade button, Themes'
  Refresh, the Jev key's Save Key, Replace Key and Remove Key, Test Decisions, Tag Last 30 Days,
  Tag All Sessions and Stop Tagging, and Phone Notifications' Enable on This Device, Turn Off on
  This Device, Remove and Send Test.

## §app.settings-dialog/experimental — Experimental's switch stages with the footer

Settings → Experimental holds the unfinished features, each off until it is turned on, under one
intro line, in one section **Features**: **Antigravity (Google)** (§app.antigravity-provider/switch,
§design.copy-deck/settings-experimental), the tab's only control. It is kept on this host, so the
where-kept word is **This host** after the switch's own label; it saves when you save. A change
here is staged, never written as it is made: it is one gated form, named "Experimental" in the
footer's status line and in the close-hold (§app.settings-dialog/save-bar).

- **What Save Changes writes.** One PUT writes Antigravity to Sova's settings file
  (`experimental.antigravity`, §app.claude-code-provider/always-on). A refusal there is the save's
  refusal and leaves the file as it was.
- **Turning Antigravity on** asks the program at once and lists its models; turning it off drops them
  from every list at once. After a save that changes Antigravity the browser reads the model list
  again at once, and again 5 seconds later when it was turned on
  (§app.antigravity-provider/catalog).
- **The Antigravity Account link**, shown while Antigravity is saved on, opens Accounts at the
  Antigravity provider part.
- **A failed read** shows "Couldn't read the experimental settings." with "Nothing was changed." and
  **Try Again**, which reloads the switch. A failed save shows "Couldn't save the experimental
  settings." with the server's reason and ends "Your saved choice is unchanged."
  (§design.copy-deck/settings-experimental).
- **The switches that left this tab.** **Slim tools** is gone because every main chat Sova hosts gets
  the slim tool forms (§app.settings-dialog/slim-tools). **Sova runs chat modes** is gone because Sova
  runs every chat's modes (§chat.mode-menu/sova-runs-modes). **Team briefing** is gone because every
  new team starts briefed; its order choice is now the normal setting **How the coordinator briefs**
  on a normal settings screen (§app/team-briefing/mode). **Hand a chat's plan to its workers** is gone
  because every chat building an implementing alignment hands it to its workers
  (§chat.alignment/worker-handoff). Adversarial review moved to Alignment
  (§app.settings-dialog/alignment), and the Claude Code provider is no switch anywhere: it is always
  on (§app.claude-code-provider/always-on).
- **Old saved choices and older pages.** The old files `<agent dir>/team-briefing.json` and
  `<agent dir>/align-worker-card.json` are left on disk untouched; a saved `on: false` turns nothing
  off, and a saved `mode: "one"` carries over only when that file had `on: true`
  (§app/team-briefing/switch, §app/team-briefing/mode). `GET /api/settings` stops returning
  `teamBriefing` and `experimental.alignWorkerCard`; `PUT /api/settings` accepts an old page's body
  naming them and drops those keys without an error, writing the rest
  (§app.claude-code-provider/always-on).
- **An experiment added later** stages its switch here and saves with the footer like the others; the
  tab needs no button of its own.

## §app.settings-dialog/extensions — The Extensions tab

Settings gains **Extensions**, a tab whose place in the rail is the screen list's (§app/settings-dialog). It lists this computer's extensions, one row each,
with **Add Extension** at the end of the list's heading. The tab saves on its own: every action and switch on it applies at once, and none
waits for the dialog's Save Changes. Its words are §design.copy-deck/settings-extensions.

- **One state per row.** Each row names the extension and its folder and shows one state, the first that
  applies:

| State | Means | The row offers |
|---|---|---|
| **Not Usable** | The entry or its description can't be used; the row says why. Nothing runs. | Remove |
| **Folder Not Found** | Its folder is gone. The program is stopped. | Choose Folder, Remove |
| **Needs a Newer Sova** | It needs newer rules than this Sova. Nothing runs. | Restart Sova or Open Updates, Remove |
| **Waiting for You** | Not approved. Nothing runs. | Review, Remove |
| **Changed** | Its code changed since you approved it. A program goes on; the row says whether with the old code or maybe the changed one, or that a file changed while the old program stopped, so the new one wasn't started (§app.extensions/approved-start). Its page and views are off, and modes it brings are paused (§app.extensions/whole-folder-approval). | the switch, Review, View Log, Remove |
| **Off** | Turned off. | the switch, Remove |
| **Stopped** | On, and its program exited or stopped answering; the row says which. | the switch, Start, View Log, Remove |
| **Starting** | On, and its program hasn't answered yet. | the switch, View Log, Remove |
| **Running** | On, and its program answers, or it has none. | the switch, Restart Program, View Log, Remove |

- **Add Extension** opens the same folder picker as New Session, on the computer Sova runs on. The folder
  being browsed is the choice, so each pick is read at once (§app.extensions/folder): it either names the
  extension, with **Review**, or says plainly why it can't be used.
- **The review**, shown before anything is on, and again for Waiting for You and Changed, states:
  the exact program, and that it runs as you with no sandbox; that its page runs on Sova's own address and
  can do what you can, including adding other extensions; that its key opens nearly all of Sova, with its
  calls recorded under its name; its cards, commands and what it offers the Overseer; the places on Sova's
  screens it adds to, one line each (e.g. "Adds a tab to New Session"); any other part it declares, in the words of
  that part's own claim; whether it
  reads your chats (§app.extensions/reads-chats); which rules it needs; and what was left out and why. A part it doesn't have is left out of the review. Nothing runs
  before **Install and Turn On**, or **Approve** for one already on the list. Cancel changes nothing.
- **Once on.** The row goes to Starting and Running with no restart (§app.extensions/loader), what it adds to
  Sova's screens shows in this window as soon as it runs, and a toast says it is on; for an extension with cards it adds that new chats can use them and open chats keep what they started
  with. The tab says the same under its intro, whenever any extension declares cards.
- **Restart Sova appears only** on Needs a Newer Sova, and only when newer code is already on this computer
  and this copy can restart itself (`running.diskAhead` and `canRestart`, §app.updates/restart). It goes to
  Settings → General, whose button is the one way to restart; the tab has no restart of its own. Otherwise
  the row offers **Open Updates** (§app/updates). Either one, with Settings already open, switches the tab to
  General and brings Server · this machine into view, with Updates just below it.
- **Remove** asks first, inline, with **Also delete its data**, unticked (§app.extensions/loader).
- **Linking without asking.** A row that is on (Stopped, Starting or Running) has a second switch,
  **Let {name} link computers without asking**, off at first, with one line under it saying what it
  allows (§mesh.lan/proposal-trust). It applies at once, as every switch here does.
- **Development mode** (§app.extensions/dev-mode). A row that is on has a **Development mode** switch, off at
  first, with a line under it saying what it means: edits to this folder go live without your review, new
  requests and modes you approved included, and anything that can write the folder can change what runs as you. The review has the same
  as a tick, unticked, at Install and Turn On and at Approve, for an extension that is turned off too, but not
  from Choose Folder, which ends the mode.
  Only your click sets either, and it stays on until you switch it off: no timer, quiet period or restart
  ends it. While it is on, the row keeps the switch in every state but Not Usable, has a Development chip, says when the last
  edit was, and never reads Changed for an edit but one that no approval can cover, in an extension that
  brings a mode (§app.extensions/whole-folder-approval). It also says when program edits wait for a reload, and why a
  description can't be used. **Let {name} link computers without asking** is then off, disabled, with why
  under it.
- **Refusing edits.** A row that is on, a Changed one too, of an extension that asks to be asked about edits, has a switch **Let {name}
  refuse edits**, on once you approved it, with one line under it: "It can stop an agent's edit before it is made."
  Off, Sova stops asking it about edits and the rest of the extension goes on (§app.extensions/edit-refused).
- **Other computers.** Peers' extensions are in a group of their own as Not Installed Here, with the computer's
  name and no actions (§mesh.sync/categories). Installing one means doing it on this computer from a
  folder here.
- **Through another computer** the tab is read-only: the rows show, with no Add Extension, switch or action,
  and it says to open Sova on the computer they belong to. A click that gets through is refused
  (§app.access/your-click).

## §app.settings-dialog/number-boxes — A number box keeps what you typed

On every tab a number box is the form kit's (§design/forms). In every Save-gated form
(§app.settings-dialog/save-bar), a number box left blank or half-typed ("", "1e", "a5", "-") keeps exactly the text in it: it is never wiped, never snapped
back to the saved or default value, and never left stuck red after a valid number is typed. While
it holds something the field doesn't take (a blank is taken only where the field says so, as
Models' "No limit") the box is red (`aria-invalid`), its own message says so, and Save waits with
the status line naming the form; typing a valid number clears all three. Only Reset to Defaults,
Cancel and a save replace the text. The boxes are text fields with a numeric keyboard
(`inputmode="numeric"`), never `type="number"`, whose browsers empty or alter what a half-typed
value holds. They are Models' requests at once per provider, Hand-off defaults' message limit, photo
and file limits, Overseer's nine limits, Session titles' two minute fields, Public links' ports,
Profiles' team numbers (where "1.", "1e" and "-" are no number either) and Merge
Queue's check time limits.

**Merge Queue's time limits** keep to the same rule with the tab's own save
(§app.merge-queue/settings-save): each check's box keeps what was typed in the gathered changes,
across tabs and a rebase onto a newer target, until Discard Changes or a save. While one isn't
whole minutes from 1 to the cap it is red, its one sentence under the box, "{check}: the time limit
in minutes must be a whole number from 1 to {cap}."; the save row names the first such box in the
same sentence, in place of "{n} changes to the project file.", and Save to {target}… (Open a PR, Push a Branch)
waits while Discard Changes stays. A blank box is an unsaved change, so the close-hold names Merge
Queue. Only the number on screen is ever saved.

The one exception is General's **Sessions in Recent** (§app.settings-dialog/general), a kit box
like the rest that keeps what was typed while you type: it has no Save to wait on, since it saves
as you type, so leaving it still repairs an unusable value to the
nearest count that works, as that section says.

## §app.settings-dialog/organizations — Hand-off defaults

The tab named **Hand-off defaults** (until now Organizations: its id and its address `#/settings/organizations` stay, and every
text that names it, "Settings → Hand-off defaults", is built from that one name, `shared/settings-screen-names.ts`): **Hand-off sessions**, the defaults for new baton sessions
(§app.baton/goal-and-loadout). First **Message limit** — how many messages a hand-off
session takes in, from everyone, before it comes back to the operator; a whole number from 1 to
1000, default 60. The hint says it applies to new sessions only ("New sessions only; sessions
already started keep theirs."). Every number box on the tab is the form kit's (§design/forms,
§app.settings-dialog/number-boxes) and its limits are one table the server's save reads too
(`shared/baton-limits.ts`): while a box holds anything but a whole number in its range it is red,
with its own sentence under it ("Message limit must be a whole number from 1 to 1,000."), and
Save-gated: the dialog's footer saves the tab (§app.settings-dialog/save-bar), and while a box is
red Save Changes is disabled and the status line names the first in page order, "Hand-off defaults:
{its sentence}". The server refuses an out-of-range value in the same sentence. A failed save shows "Couldn't save the message limit." at the
form's end, with the reason and "Your saved limit is unchanged."
Below it, **Photos in gathering chats** (§app.baton/images): **People can send photos** (on by
default), **Per message** 1–8 (default 4), **Largest photo (MB)** 1–10 (default 5) and **Per
conversation** 1–200 (default 40), each box's hint its range, with the hint "Applies to every
gathering session on this host, from its next message." under them. Checked like the limit, even
while photos are off and the boxes greyed: "Photos per message must be a whole number from 1 to
8.", "Largest photo (MB) must be a whole number from 1 to 10.", "Photos per conversation must be a
whole number from 1 to 200."
Below it, **Files in gathering chats** (§app.baton/files): **Largest file (MB)** 1–25 (default 25),
with the hint "Applies to gathering sessions that take files, from the next upload." Checked the
same way: "Largest file (MB) must be a whole number from 1 to 25."
Below it, **Project Assistant** (§app.project-assistant/models): one control, **Default model**,
showing the default's model and thinking level ("Opus 5.5 · medium") with its price once saved (a
price that can't be read says "Couldn't read the price.", never the server's own text), or
`Choose Model` while there is none; it opens the chat composer's model picker (the model row and
its thinking ladder, then providers and models). The hint says "Every organization uses it unless
it picks its own." Under it, when the model can't see images: "This model can't see photos:
owners who follow it won't get an attach button."; when Settings → Models turned it off:
"Settings → Models turned this model off: organizations that follow it aren't ready."; when this
host can't run it: "This host can't run this model: organizations that follow it aren't ready."
The pick joins the tab's draft and saves with Save Changes like the fields above.
Host state, not the workspace repo: `<stateRoot>/baton-settings.json`, read and written through
`GET`/`PUT /api/baton/settings {messagesMax, photos?: {enabled, perMessage, maxBytes,
perConversation}, files?: {maxBytes}}` (400 outside the bounds, and for an `assistant` key; GET
also answers `assistant`, the default model with its price, or `null`; a missing or corrupt file
reads as 60, the photo and file defaults and no default model, each field on its own). The default
model is written through its own route, `PUT /api/settings/project-assistant {assistant: {model,
thinking?} | null}` (400 for a model not written as provider/model or an unknown thinking level),
which a mesh peer reaches only with `admin` (§app.project-assistant/models); Save Changes sends it
after the other fields, and only when the pick differs from the stored one.

## §app.settings-dialog/toggle-target — What a press on a toggle's row does

Every switch, checkbox and radio in Settings is a label row: the native input hidden inside it, so
the label's text and its control are one target, at least 44px tall. How wide it is follows how the row is drawn.

- **A row that spreads its text and its switch across the panel** is one target from edge to edge, its hint included.
  Every switch that has a row of its own is drawn so (§design.forms/layout): General's **Summary line** and Mesh's
  sync rows, and now also Profiles' **Pause the team** and spec-writer switches, Summaries' **Fallback** switch and
  the Decisions switches.
- **A radio or checkbox that stands by itself,** beside others or alone, is only as wide as its box and its words: a
  click on the empty space beside it does nothing. Profiles' add-ons are such checkboxes.
- **A choice card** is a target as a whole card (Overseer's proactivity). A checkbox inside a question
  (§design.forms/questions) has the question's whole line.
- **A switch named by its column or by the row it is in** (Models' switches, a login's Use) is a target only
  around itself: elsewhere the line does what the line does.

## §app.settings-dialog/voice — Voice

The Voice tab sets up and looks after this host's dictation engine (§chat/voice): whisper.cpp
`v1.9.4` and the default model `ggml-large-v3-turbo-q5_0` (574,041,195 bytes, pinned sha256
`394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2`), which setup installs. Other
models come from a pinned catalog in the Models section (§app.settings-dialog/voice-models). The
install and the active model are the machine's, not this browser's: everything lives under
`<state root>/voice/` (`SOVA_VOICE_DIR` overrides it), so any client — desktop or phone — sees the
same install and the same progress. How this device decodes, and its calibration, are the
device's own (§chat.voice/decoding, §app.settings-dialog/voice-calibration). The composer's mic opens the same setup as a sheet when voice isn't ready; both
render one view.

- **Before setup** the view says what will happen — the GPU backend detected (Vulkan, Metal or
  CUDA, with the device when known, else CPU), a whisper.cpp build of a few minutes (or, for CPU,
  a prebuilt binary), and the 574 MB model download — and offers one primary, `Set Up Voice`.
  Nothing downloads or builds before that press.
- **One press, then automatic.** `POST /api/voice/install` (202; 409 while a job runs) starts a job
  in the server process, one at a time, guarded by a lock file in the voice folder. It survives the
  browser closing. Steps, in order, each shown with its state (pending, running, done, skipped,
  failed) and a progress figure where it has one:
  1. **Detect** — OS, architecture, package manager, build tools, and the GPU backend: Metal on
     Apple silicon; CUDA when `nvcc` and `nvidia-smi` are both present; Vulkan when a loader and an
     ICD are present; otherwise CPU.
  2. **Packages** — what the build needs and is missing. Sova never runs `sudo` or a package
     manager: when something is missing the job stops in **needs packages**, and the view shows
     the exact one-line command for the detected package manager in a mono block with `Copy
     Command` and `Check Again` (which re-runs the job from detection), plus `Use CPU Instead` where
     a prebuilt CPU binary exists for this host.
  3. **Source** — the pinned whisper.cpp tag tarball, or for CPU on Linux x64/arm64 (glibc 2.35 or
     newer) the pinned prebuilt release with its sha256 checked; resumed with HTTP ranges.
  4. **Build** — `cmake` with the backend's flag, static libraries, only the `whisper-server`
     target, at low priority; progress from the build's percentages. The binary is renamed into
     `bin/` atomically and the build tree is removed. Skipped for the prebuilt.
  5. **Model** — first an import: a file of the exact size and sha256 already on this machine in a
     known folder is copied (a reflink where the file system has them) instead of downloaded; then
     a ranged, resumable download with a streaming sha256. A mismatch deletes the file and fails the
     step. Free disk space is checked first.
  6. **Self-test** — starts the server and transcribes a committed 3-second clip; it passes when the
     transcript has the expected words, and records the time and whether the GPU was really used.
  7. **Finish** — writes `install.json`, which is what "ready" means.
  Every step checks its own result first and reports **skipped** when it is already satisfied, so
  the job is idempotent and resumes after a cancel, a failure or a server restart. `Cancel Setup`
  stops it where it is.
- **Failed** is a panel (§design.forms/status-panels) titled with the step, with its error, `Retry` (primary), `Use CPU Instead` where a prebuilt
  CPU binary exists and the job wasn't already CPU, and the log.
- **The log** — the job's recent lines, 24-hour times, in a collapsible block (`Show Log`), read
  with `GET /api/voice?since=<seq>`. The tab and the sheet poll that every second while a job runs
  and every 10 seconds otherwise, only while mounted.
- **Ready**, the tab shows one panel titled Ready — backend and device, the self-test time, the active
  model and its engine, disk used, and whether the engine is loaded, with `Test Microphone` (records up to 3
  seconds and shows the transcript, inserting nothing) — then the
  **Models** section
  (§app.settings-dialog/voice-models), the **This Device** section with calibration
  (§app.settings-dialog/voice-calibration), and last, apart from everything else, `Repair` (runs
  every step again with verification forced: every downloaded model re-hashed — a wrong one is
  deleted, and only the active one fetched again — the binaries probed, a fresh self-test on the
  active model; voice isn't ready until it passes) and `Uninstall Voice`
  (destructive; a confirmation says the voice folder and its size go away — whisper.cpp,
  transcribe.cpp when Parakeet was downloaded, every model, the kept calibration clips and the logs
  — and system packages stay installed).
- **CLI.** `pnpm run voice:install [status|install|repair|uninstall] [--cpu] [--yes] [--dir <path>]`
  runs the same job with a console reporter, for a headless host; it refuses while a server holds
  the lock. `pnpm run voice:install models [list | download <id>|--all | delete <id> | use <id> |
  test <id>|--all]` does the Models section's jobs the same way; `test` self-tests a downloaded model
  without switching to it and reports its time and GPU memory.
- **Knobs** for tests and odd hosts: `SOVA_VOICE_DIR` (the folder), `SOVA_VOICE_PATH` (the PATH
  detection and the build use), `SOVA_VOICE_IMPORT_DIRS` (the folders the import checks, `:`-separated),
  `SOVA_VOICE_IDLE_MS` (the idle unload), `SOVA_VOICE_WHISPER_BIN` (a stand-in server, such as
  `scripts/fake-whisper-server.mjs`, which makes voice ready without an install),
  `SOVA_VOICE_WHISPER_GPU=1` (that stand-in counts as a GPU install, so calibration uses the GPU
  grid), and `SOVA_VOICE_TRANSCRIBE_BIN` (a stand-in for Parakeet's host; the same fake server
  answers as it when its model ends in `.gguf`).

## §app.settings-dialog/voice-models — Voice models

The Models section of the Ready view: a pinned catalog of speech models this host can download,
verify, switch to and delete. One model is active for the whole host (§chat.voice/runtime); every
device follows it, each with its own saved settings for that model or the defaults
(§chat.voice/decoding).

**The catalog** is pinned in code, every size and sha256 checked against its source on the day it
was written, like the rest of the pins. There is no remote list, and no network request happens
until a press.

| Model | Engine | Download | Languages |
|---|---|---|---|
| large-v3-turbo · q5_0 (default, `Recommended`) | whisper.cpp | 574 MB | English and 99 more |
| large-v3-turbo · q8_0 | whisper.cpp | 874 MB | English and 99 more |
| large-v3-turbo · f16 | whisper.cpp | 1.62 GB | English and 99 more |
| large-v3 · q5_0 | whisper.cpp | 1.08 GB | English and 99 more |
| distil-large-v3.5 · f16 | whisper.cpp | 1.52 GB | English only |
| Parakeet TDT 0.6B v2 · q8_0 | transcribe.cpp | 751 MB: the 730 MB model and the 22 MB engine | English only |

Parakeet appears only on a Linux x86_64 host, where transcribe.cpp's prebuilt release runs. It takes
no prompt and no voice detection, so it can't be tuned: calibration scores it but never changes its
settings (§app.settings-dialog/voice-calibration). The Silero voice-detection model is part of the
catalog but not a row (§chat.voice/decoding).

- **Rows.** One list, a row per model, smallest first, each at least 44px, its actions at the row's end, wrapping
  under the name where they don't fit. A row shows the name and quantization, then a caption: size,
  languages and state. States: not downloaded (`Download`) · downloading (the figure, then a meter,
  then `Cancel Download`) · checking (the streaming hash's percent) · downloaded (`Use This Model`,
  `Delete Model`) · in use (a chip `In Use`, and the self-test time) · failed (the reason, `Retry`).
- **Download** is a job like setup: it survives the browser closing and a server restart resumes
  it. It uses setup's model step — an import first (a file of the exact size and sha256 in a known
  folder is copied, and the row says where from), then a ranged, resumable download with a
  streaming sha256; a mismatch deletes the file and fails. Free disk space is checked first: with
  less than the model's size plus 50 MB free, `Download` is `aria-disabled` and says what it needs.
  Parakeet's first download also fetches the transcribe.cpp release (pinned size and sha256) and
  compiles Sova's small host for it with the host's C compiler, and the disk check counts both.
  Without a C compiler the row stops in **needs packages**, showing the same one-line command and
  `Copy Command` and `Check Again` as setup's Packages step; Sova never runs `sudo`. One
  job at a time, under setup's lock: while one runs, the other rows' `Download` is `aria-disabled`
  with the reason. `POST /api/voice/models/<id>/download` (202; 409 while a job runs or the id is
  unknown); `POST /api/voice/models/cancel` cancels the one running model job.
- **Switch.** `Use This Model` (`POST /api/voice/models/<id>/use`, 202) stops the engine, starts
  the chosen model and runs the self-test on it; the row says `Testing…` meanwhile. Every model,
  Parakeet included, passes on the same rule, which needs no prompt: a non-empty transcript with at
  least 2 of the self-test clip's 4 words, case ignored. Then the model becomes active for the
  whole host. If it
  fails, the old model stays active and the row says so, with what it heard. Refused (409) for a
  model not downloaded, while any job runs, and while a calibration sweep runs. A refused switch shows its
  reason once and reads the host's voice status again, so the rows show what is true now.
- **Delete.** `Delete Model` is a plain button in its row; it asks in place, and only the question's `Delete` is
  red (§design.forms/questions); the file and any partial download go. Calibration results for that model stay, in
  case it comes back. The model in use has no Delete; its row's `title` says to switch first.
  `DELETE /api/voice/models/<id>` answers `{freed}`, and 409 for the active model or one
  downloading.
- **Disk line.** One caption under the list: how many models are on disk, their total size, and
  the free space on the voice folder's disk.

## §app.settings-dialog/voice-calibration — Voice calibration

The **This Device** section of the Ready view finds the best decoding settings for the device
you're using, on the active model, from sentences you read aloud with known text, and saves them
for this device (§chat.voice/decoding). Everything happens inside the scrolling panel: the flow
replaces the section's body, and nothing opens over Settings (§app.settings-dialog/one-height).

- **The section, at rest.** One panel (§design.forms/status-panels): "This device: {label}", then whether it is calibrated for the active
  model (when, on how many clips, its word error and time per clip) or uses the defaults, then
  `Calibrate This Device` (or `Calibrate Again`), and `Delete Clips` when clips are kept
  (destructive, inline confirm). Below it,
  the other devices that have saved settings, each with its label, when it was last seen, the
  models it's calibrated for, and `Forget` (a plain button; its inline confirm's yes is red; its settings and clips go). An
  unsupported browser context (§chat.voice/button) disables `Calibrate This Device` with the same
  reason in its `title`.
- **Sentences.** Six fixed sentences, each with its reference text, five of them using Sova's
  jargon (Sova, worktree, Overseer, statechart, subagent) and one with none, as the control; then an
  optional passage of about 35 seconds. Shown one at a time, large, under "Sentence {i} of {n}",
  with no highlighting. The reference texts avoid digits and times, so normalization can't move a
  score.
- **Recording** is the composer's: tap to start, tap to stop, with the same capture pipeline
  (§chat.voice/capture), `startCapture` called synchronously in the press. While recording, the
  button is accent-filled `Stop Recording` with the stop glyph, and the time and the level (number
  first, then the bar) show under the sentence. A sentence stops itself at 20 s, the passage at
  60 s. On stop the clip uploads at once (`PUT /api/voice/calibration/clips/<n>?device=<id>`, the
  same WAV checks as transcribe plus the clip check, §app.settings-dialog/voice-clip-check,
  replacing any earlier take), then `Next Sentence`, `Record Again`,
  `Skip Sentence`. A clip whose level never rose above the speech threshold isn't uploaded; the
  line says so. If the page goes to the background mid-recording, the take is dropped (a cut
  sentence is worse than none) and the line says to record it again. `Esc` while recording cancels
  the recording only, never Settings. `Cancel Calibration` leaves the flow and keeps the clips
  already uploaded.
- **Kept clips.** A device's clips are kept on this host under `<state root>/voice/calibration/<device id>/`,
  so it can be calibrated again on another model without reading again. They come only from that
  device and are scored only for it. `Delete Clips` (`DELETE /api/voice/calibration/clips?device=<id>`)
  removes this device's clips and runs; `DELETE /api/voice/calibration/clips/<n>?device=<id>` removes one take.
  Forget and Uninstall remove them too.
- **The sweep.** `Find Best Settings` (primary; needs at least 4 clips) starts a server job
  (`POST /api/voice/calibration/run?device=<id>`, 202), after an estimate of how long it takes. On
  a GPU install it tries 12 settings — prompt {none, hotword list, hotword sentence} × beam {1, 5} ×
  voice detection {off, on} — and on a CPU install 4 — prompt {list, sentence} × beam {1, 5}, voice
  detection off — all with the 0.2 fallback (on clips a few seconds long it almost never fires, so
  trying it off doubled the sweep for nothing). The device's current settings are always among them,
  run first and again last; each clip is decoded as dictation would decode it, with the folder
  hint of this device's last dictation on this host (§chat.voice/transcribe), if any; clips go round-robin, and each
  setting's time is its median. It runs through the dictation-first lane (§chat.voice/runtime), so
  dictating on any device keeps working and the progress says "Paused for dictation." meanwhile.
  Progress: which setting of how many, a meter, time left, and the best so far. You can close
  Settings: the job keeps going on this host, and reopening shows it. `Stop Calibration` keeps what
  has been scored. One sweep runs on the host at a time: while another device's runs, `Find Best
  Settings` is `aria-disabled` with the reason (recording still works). A model switch is refused
  while it runs. On Parakeet there is nothing to sweep:
  the job is one scoring run of the clips, giving one results row.
- **Scoring.** What was heard is scored after the jargon post-correction dictation applies
  (§chat.voice/jargon-fixes). Word error is the normalized word error rate against the reference
  (case and punctuation ignored, and a compound split in two — "work tree", "state chart", "sub
  agent", "type script" — counted as the one word it is, so one spelling slip is one error). A
  transcript that repeats a run of 6 or more words of the prompt it was decoded with is the model
  echoing its prompt, not hearing: it scores as nothing heard. Jargon hits count each jargon word
  (Sova, worktree, Overseer, statechart, subagent, TypeScript, Claude) aligned with the same word,
  heard as written, at its place in the word alignment — a jargon word elsewhere in the transcript
  doesn't count; edge punctuation and a possessive 's don't matter ("Sova's" counts), a hyphen or a
  split does ("sub-agent" misses) — and "Sova" counts only capitalized. The best setting has the
  fewest word errors; among settings within 1 word of it, more jargon hits win, then fewer errors,
  then the shorter time per clip. The device's current settings stay first unless the best of the
  others has at least 3 fewer word errors: on about 100 words a smaller gain is noise. A setting
  scored on fewer clips (a stopped run) ranks after every fully scored one.
- **Voice detection unavailable.** If the Silero model can't be fetched, the sweep skips the
  settings with voice detection on and the results say so; it never scores them without it.
- **Results** as rows of a list that open in place, not a table: the top 5 plus the current settings, always shown and
  labelled `Current`. A row reads its settings in words, then word error, jargon hits ("{h} of
  {n}") and time per clip. Opening a row shows each clip's reference and what was heard, missed
  words marked `−`, extra words `+`, and a jargon word heard in the wrong case `~` (a sign, never
  color alone). The caption says the order in
  one sentence.
- **A busy host.** When the host was busy during the sweep, the results carry a banner-warn saying
  the times may be slower than usual and word error isn't affected.
- **Applied automatically.** When the sweep completes, the server saves the best setting at once
  for this device and the active model, and the results say so with `Revert to Previous`
  (`POST /api/voice/calibration/revert?device=<id>`), which puts back what was saved before. Any
  other row has `Use These Settings`, which saves that row
  (`POST /api/voice/calibration/apply?device=<id>` with the chosen row); the results then say so, and
  `Revert to Previous` stays while there is something to put back. If the current settings rank first (no setting beat them by 3 words or more), nothing changes and the results say so. A
  stopped or failed sweep applies nothing; its rows still offer `Use These Settings`, which
  saves that row's settings as chosen, with no calibration summary (only a completed run gives one). On Parakeet
  nothing is applied: its score is one row labelled with the model, shown beside the device's
  results for the whisper models, to compare. The scores shown for other models, Parakeet included, come only from
  each model's last completed run; a stopped or failed run never supplies one. A new run replaces the device's results for that
  model; there is no separate discard.
- **No Save.** Applying, reverting, forgetting and model jobs are immediate actions, like
  Uninstall: Voice has no staged form and no part in the footer's Save (§app.settings-dialog/save-bar).

## §app.settings-dialog/voice-clip-check — Calibration clip check

A calibration clip is checked on upload, before it is kept, because a damaged clip makes every
model look bad. It is refused (400) with one plain sentence naming the first cause found, and the
sentence step shows that sentence on its status line; nothing is kept:

- **Clipping** — more than 0.1% of samples at full scale: "This clip is clipping: the mic is too
  loud. Lower its input level and record again."
- **Too quiet** — no 20 ms stretch louder than −40 dBFS: "This clip is too quiet to score. Move
  closer to the mic or raise its input level, and record again."
- **Digital silence** — a run of exactly-zero samples longer than 50 ms between the first and last
  speech (a 20 ms stretch above −40 dBFS), or more than 10% of all samples exactly zero: "This clip
  has digital silence inside speech — a system noise gate (like EasyEffects' RNNoise VAD) is
  cutting your voice. Turn it off and record again." A raw mic always carries some noise, so exact
  zeros only come from processing.
- **Cut off** — speech still running in the last 160 ms, judged against the clip's own levels so a
  phone's noisier raw mic and the knock of the finger tapping Stop don't count: the tail's level is
  the 4th quietest of its eight 20 ms stretches (a knock up to about 60 ms can't move it, and 80 ms
  of quiet after the last word passes), and it must
  be above −45 dBFS, at least 12 dB above the clip's noise floor (its 10th-percentile 20 ms
  stretch) and within 20 dB of its speech level (the 90th percentile of its stretches above −40
  dBFS): "This clip ends mid-word. Record it again and stop a moment after the last word." A clip
  less than a tenth of it quiet has its floor near its speech level, so it is rarely flagged.

## §app.settings-dialog/outreach — Outreach

Settings → Outreach (§app/outreach) sets how this host reaches the WhatsApp sender of each number
it sends from, after Public links in the rail. It is Save-gated (§app.settings-dialog/save-bar):
**Numbers** (the default, added numbers, labels, This host's optional socket path) and **Accept
sends from** are staged and written by Save
Changes, as the form "Outreach". `#/settings/<tab>` (Needs you's Open Outreach Settings, a phone
notification's tap) opens Settings at that tab over the screen it was followed from, the address
put back to that screen's without a history entry.

- **Numbers** (§app.outreach/sender-list): **Default sender**, one list that picks the default or **Off**; then
  each sender this host can use, a row that opens in place (§design.forms/opening-rows), one at a time, the
  default's open at first; then **Add a Number** and **Check Again**. The open row is the managed number: its state, its
  **Label**, its facts, its controls, and **Remove Number** for an added one. Folded, a row keeps its name and
  chips and says its number and today's use, or why it can't be used. The state is
  as the server last read it, read again every 5 seconds while the page is open, as a chip and a
  sentence: Off ("Nothing is sent from this host."); Not reachable ("Not reachable: {why}");
  Connected ("Connected: sends go at once."), or Paused ("Connected, but the sender is paused: every
  send through it is refused until it is resumed."); Reconnecting ("{why} It tries again at {time},
  in {n}."); Connecting; Linking; Not paired ("Link a phone to send from: Link a Phone below, or
  sova-whatsapp pair on this host.", or through a peer "Link a phone on the sender's host."); Logged
  out ("The phone unlinked this device. Unlink this number, then link a phone again.", or through a
  peer "Link it again on the sender's host."); Replaced ("Another copy of the sender took over this
  number. Stop that copy, then reconnect."); Blocked ("{why} Sending stays paused until the sender
  is resumed."); Down, waiting ("Waiting until {time}, in {n} to reconnect. {why}") or not ("{why}
  It won't reconnect on its own: reconnect it."). The facts: since when (any state but Connected and
  Off), the number's last three digits, sends and automatic reconnects against their limits this hour
  and in 24 h. The controls are §app.outreach/sender-controls and §app.outreach/sender-link; **Check
  Again**, under the list, re-reads the state and the list at once.
- **Accept sends from** (shown only while the default sender runs on this host: This host or an
  added number): one list, **No other host** · **These peers** · **All peers**; under These peers, a switch per peer,
  including any the saved list names that this host no longer sees. Other hosts send through this
  host's default number only as listed here. These peers picked with none on changes nothing yet, and says so; it
  brings back the peers that were on before another choice was picked, unless a save came between.
- **Pause all sending from this host**, a switch that applies at once (an action, not part of the
  draft): while on, every send from this host is refused with "Outreach is paused.".
- **Protected paths**: the paths §app.outreach/secrets covers, one per line, under "Hidden from
  the Overseer's file tools:"; a warn banner when the managed number's auth directory (the one its
  sender reports, else the configured or default one) is one that sandboxed agents can still read.
- A closing note: "Links you send stay in your own WhatsApp chat history: anyone with your phone
  can open them." and a pointer to `docs/outreach/whatsapp.md`, the guide to installing a sender.

## §app.settings-dialog/slim-tools — Slim tools: the one form for every main chat Sova hosts

Every main chat Sova hosts (an ordinary chat, a coding session, the merge thread and its reviewers, the
release chat) gets the slim tool forms: shorter tool descriptions, with rarely needed rules a lookup away (below).
There is no switch and no other form for a main chat: the long main-chat forms are retired, and Settings →
Experimental no longer offers Slim tools (§design.copy-deck/settings-experimental). Workers and team members keep
their own forms, unchanged (below).

- **When a chat takes it.** At each start and each reload; nothing is recorded in the chat. A chat started by an
  older Sova with the long forms keeps them until it starts again or reloads.
- **The old setting.** A value an earlier Sova saved as `experimental.slimTools` (`fold`, `off` or anything else)
  is ignored: never read, never moved, and it changes no chat. A save from an older page that still sends
  `experimental.slimTools` is answered as any other save, the value dropped, never refused.
- **How it reaches the chat.** Sova starts each main chat it hosts with the slim form, handed to the chat's
  extensions and to the tools Sova's server builds for that start. Workers and team members (pi workers and Claude
  Code workers alike) are not given it: their tool texts stay as they were before this change, word for word
  (`show_changes`' and `vis_guide`'s long descriptions, a worker's spec block, the whole `project_verbs` tool),
  and they have no agent or team tools. Neither is the Overseer: it loads the operator's extensions, and Sova
  starts it without the slim form, so it keeps the long forms. The baton and a project's overseer load no
  extensions and are unchanged.
- **What it is.** The 13 agent and team tools become two (§app.teams/slim-tools); the align tool and the mode
  section take a compact form (§chat.alignment/slim-tools); `project_verbs` shows a main chat only what it may call
  (§app.project-services/slim-tools); `worktree` and `show_changes` carry shorter descriptions, each rule once
  (`worktree`'s in its guidelines, `show_changes`' example with its coverage refusal), and accept exactly the
  arguments the long forms accepted (`worktree` has only this form, wherever it loads); `vis_guide` and `vis_check` take one-line descriptions; pi's docs section is a
  short pointer to pi's documentation folders.
- **Within 20,000 tokens.** A default chat (Delegate with align, spec and vis, Adversarial review and Visuals on)
  carries at most 20,000 tokens of tool definitions and system text in its first request, counted as the A/B campaign
  counts them (characters / 3, with Sova's Search and Read definitions as a real chat carries them,
  §app.web-search/descriptions); a test fails above it. A
  trim to fit never removes spawn's hand-off line (a settled worker wakes the chat), the shared-folder sentence or
  the review rule.
