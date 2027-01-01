# §site/docs — The docs pages on Sova's site

The site's `/docs/` section explains Sova to the person running it: how a chat's modes shape what
the agent does, the features the landing page names and their settings, and how to install it. Each page is a
hand-written Markdown file in the site's docs collection, written in the user's words from the
claims its record `requires`, and it promises nothing those claims don't say. The pages carry no §
ids, no source paths and no API routes; this area is where a page's sources are recorded, so a
change to a claim names the pages it reaches (`impact`) and a page names the claims it rests on
(`where`). The docs pages, and the layout, styles and data they are built from, sit inside the spec's code boundary; the rest of the site (the landing, Mesh and Organizations pages, brand, icons, images, screenshots, mock-ups, tooling and generated files) is excluded from it on purpose.

## §site.docs/frame — How a docs page is built

Every `/docs/` page is one Markdown file in the docs collection (`src/content/docs/`); its path is
its URL under `/docs/`, and an `index.md` is its folder's own page. Each file's front matter gives
a title, a description, a group (Start, Modes, Features, Extending or Setup), an optional subgroup (Major or
Minor, under Modes) and an order. Pages are listed by group in that order, then a group's own pages
before each subgroup, then by `order`; the sidebar and Previous/Next follow that sequence. The
Modes group holds only pages about modes, and only a page about a mode sits in a subgroup (Major or
Minor); a page about something else goes in another group. A page
shows the shared header, the page list grouped with subgroups as labelled indented lists (a sticky
sidebar from 1024px wide, a `<details>` menu above the page below that, no script), an eyebrow with
the group or subgroup label, the title, the description as a lead, the body, Previous/Next links,
and a footer with links to Sova home, Sova on GitHub, the licence and pi, and the revision and date the pages
were written from the spec. Nothing on a page widens it: each table sits in its own sideways
scrolling region named after the heading above it, code blocks scroll inside themselves and inline
code breaks anywhere. Code blocks are plain, in the site's own colours, with no syntax highlighting.
A page may place a product screenshot with a `<!-- screen: <shot id> | <words> -->` line: it becomes
a figure the column's width, served as AVIF and WebP at several widths, its words the screens
manifest's (else the line's own). A shot not captured yet leaves nothing on the page, and the build
warns but never fails for it.
The site builds to static HTML and CSS.

## §site.docs/chrome — The header and theme the docs pages share

The docs pages share the site's base page and header. The header shows the Sova mark linking home,
a "← Back to Sova" link, a Docs link marked current, Mesh and Organizations links where the bar has
room, a GitHub link and a theme toggle. The site is dark by default, like the app; the toggle
switches light and dark, sets the browser's theme colour, updates its label and pressed state, and
is remembered in the browser so a later page opens in the saved theme without flashing the other.
Every page has a Skip to Content link, a title and description with matching social-card metadata,
and the site's fonts and colour tokens.

## §site.docs/index — Sova docs (`/docs/`)

The front page: what a mode is, a table with a row per major and minor mode (Create and memory among
them, a project's own modes as one row), and links to the feature, extending and setup pages.

## §site.docs/modes — Modes (`/docs/modes/`)

The major and minor modes side by side, the three major modes in the mode menu's words, switching
them per chat from the composer's mode menu,
saving a chat's modes for new chats with the menu's Update {name}, offered whenever it would change
something, on a built-in profile too (it becomes yours, with a Yours chip, and Reset to Defaults
beside the button, which asks first and then says what new chats start in, a new user's modes where
they apply), why there is no button when only memory or project modes are on, with the button reading
Saved and the foot saying what new chats start with after the press, in a project or not, what new
users' chats start in (Delegate with align and vis until they choose otherwise, each kept when only
another changes; people who already used Sova on that computer keep what they had; never copied to
other computers; automations and scheduled playbooks that name no modes start in the modes you saved,
else normal), and that the default profile is chosen in Settings → Profiles, not in the
menu (new chats' memory type and strict flag stay `mode.json`'s; never Create, which is chosen per chat),
strict, how replies read in every chat you talk to, whatever its modes (a short summary; a quick question's
answer in a line or two and nothing more, anything bigger the full report after it; nothing folded; a mode's own shape wins, workers, a project's assistant, a hand-off, the merge queue's own chats and a release's chat keep theirs, a playbook
run follows its playbook's report where it sets one; §chat.mode-menu/reply-shape),
that Sova runs every chat's modes with no switch and with no pi mode extension linked (§chat.mode-menu/sova-runs-modes), a short memory section that
links to its own page (§site.docs/memory), that a pi terminal has no modes (§chat.mode-menu/terminal), what workers get (spec, and each
project mode that says so), and the sessions that choose their own mode, and a project's own minor modes (§site.docs/project-modes).

## §site.docs/normal — Normal (`/docs/modes/normal/`)

What new chats start in unless you saved Delegate as your default or are new to Sova, whose chats
start in Delegate (§chat.mode-menu/starting-modes): the agent you chat with does the work itself and
can still start workers and teams; when to choose it over Delegate (one agent that talks with you and
does the work,
keeping the whole conversation, with no hand-off); switching to and from Delegate; the Overseer
always runs in it.

## §site.docs/delegate — Delegate (`/docs/modes/delegate/`)

The orchestrating major mode, which a new user's chats already start in
(§chat.mode-menu/starting-modes): the four kinds of work and where each is routed (the gear opening
Settings → Profiles on the profile this chat's helpers run on, and a table of the built-in Claude,
OpenAI and DeepSeek profiles' routes, Claude's planning by plan), that with no profile helpers run on
the chat's own model, fallbacks, teams (linking to their own page,
§site.docs/teams), watching workers, and workers after a restart. It names no Off.
Create (§site.docs/create) does all of this and shares these settings.

## §site.docs/teams — Teams (`/docs/teams/`)

The first page of the Features group, linked from the Delegate page, the docs front page and the
landing's Teams section: getting a team (asking for one in Delegate always starts a real team, and
when the agent starts one unasked; any major mode can), what a team starts with (name and shared
objective, one role per member, declared ownership that is a plan, not a lock), all or nothing at
start and the limits of 24 running workers per chat and 24 seats per team; how members talk
(`team_msg`, `team_inbox`, `team_ask`) with examples of members settling things between themselves;
the inbox (idle members woken, busy ones never interrupted, urgent items at the next step, questions
waiting for an answer, a replaced member's messages going to its successor, inbox zero and the
safety net, open items returned to their senders, nothing lost to a restart); the coordinator and
the monitor every team gets from Sova (the chat names only the members who do the work, so a team
runs 2 more workers than it names and small independent jobs are cheaper as separate workers; their
models from the profile's Teams section, else the chat's own model, the built-in OpenAI profile's
example; each
member the chat names runs on its work kind's model, a planning or investigation member never edits,
and a member named with neither a kind nor a model is refused); how every team starts (the chat
writes the objective with what the coordinator needs because it has not seen the conversation:
Copy the user's decisions and limits word for word under "The user said:", and keep anything you add
or assume outside it. Add what applies: findings, attempts, what was turned down and why; open
questions and who decides. Its
members: a member named without a prompt is created from its role alone and reads Waiting for brief;
a member named with a prompt starts with that task; an agreed-list team's tasks go to its
coordinator; before briefing the
coordinator reads what it was given and looks at the project, asks the chat when a fact, limit or
decision is missing and holds only the member that depends on the answer, and its briefs say: Copy
every limit, decision and turned-down idea that bears on it under "From the chat:", word for word,
never summarised. Keep what is marked as the user's marked that way, and mark nothing else as
theirs. It writes each brief and
starts it, All at once or One at a time by the normal setting, and a team keeps the way it started,
§app.teams/briefing, §app/team-briefing); and a team building from a list of what the user
agreed (its coordinator divides the promises before anyone builds, then briefs members, the chat's tasks go to it, and
it is settled when the team is created); the
coordinator (sees every assignment and the roster, steers by role, answers members' questions, the
one voice back to the user's chat with `team_report` and `team_ask`, its questions reaching a
working chat after its current step and ending a wait on workers (`agent_ops` wait), its own result starting a turn only
once no member works, successors and handover notes, a team with no live coordinator reporting to
the chat directly); the monitor (context wrap-up, the
usage pause and resume with an early resume refused, no checks while the team is idle); watching a
team (the composer's count, the Session detail pane's member rows, the Inbox tab, read-only, and
the Agents page's Session details).

## §site.docs/subagent-profiles — Profiles (`/docs/subagent-profiles/`)

What a profile holds, in its two parts: When a Chat Starts (the mode and add-ons a chat starts in,
its tools and session powers) and Models (the chat's own model and its helpers', its alignment
override included; its Teams section chooses the models of the coordinator and monitor every team
gets, else they run on the chat's own model). How a new chat starts on this computer's one default
profile, how a chat switches its profile after a usage limit, or any time, all at once (its Models part), what "(edited)"
means, editing profiles in Settings → Profiles (there is no Subagents tab; the This chat chip, the
Jump to row, Teams on the chat's own model), the built-in Claude, OpenAI and DeepSeek profiles (a
**Built in** section with their routes, listed only where their account is connected, editable in
place: your first saved change makes one yours, frozen, with a Yours chip and Reset to Defaults, in
Settings and in the mode menu, which brings back what Sova ships now, modes and models, and leaves
starting modes changed elsewhere since; which Claude plans plan on Fable and which on Opus),
and the default until you choose one, which follows the connected accounts (Claude, else
OpenAI, else DeepSeek). There is no Off: no helpers means turning Delegate off. A profile never
turns on a project mode. The page sits in the Features group, not under Modes: a profile is not a
mode.

## §site.docs/align — Align and alignments (`/docs/modes/align/`)

The align minor mode: when an alignment opens (Eager, the default, for any request that implies
work; Careful, only when the user wants the product changed or the agent can't tell, questions
answered in chat; on both, nothing built before a confirmed card and a go-ahead to a plan sketched
in chat opens a card first), that a reply recording an alignment is a sentence or two naming the
card while every other reply opens with a short summary and then gives the full report, nothing
folded (§chat.mode-menu/reply-shape), what an alignment holds, answering it, how an answer
can be delegated or recorded during implementation, and why accepting advice does not make its
reasoning the user's (§chat.alignment/decision). It covers Settings → Alignment (eagerness, writing
style, Visuals, review), the card, the composer's badge and session mark, Needs you and notifications, the terminal
viewer, and, under “Where align isn't available”, **Handing a plan to its workers**: an implementing
alignment is handed to the workers a chat starts, in their prompt (§chat.alignment/worker-handoff):
a team's coordinator gets the whole card, labelled so nothing unpicked or turned down reads as a
decision, a single worker gets the shortened card plus what was turned down, and team members get
the member plan line: the builds-to line when an implementing plan is handed over, or the
reference-only line when the only plan is one the chat named for reference.

## §site.docs/align-review — Adversarial review (`/docs/modes/align/review/`)

The review of an alignment's plan and implementation: turning it on, the Reviewer
route, when it runs, blockers, and what the card shows.

## §site.docs/spec-mode — Spec (`/docs/modes/spec/`)

The spec minor mode: its guide's two parts, plus a chat's `AGREED.md` (finding your way on every
turn, the writing procedure once, before the first behavior-changing edit or with the first census
note or an alignment's go-ahead or at the first tool call touching a draft holding an agreed list),
working from the project's spec, the read-only `spec` tool every chat you code in and every worker
but a team's monitor has for those look-ups, spec on or off (§app.spec-lookup/spec-tool), whose copy
of the spec tools a chat, its workers, the merge queue and releases run (§tools.spec/mode-reading),
the review tool `spec_review`, listed only with spec on, the census note and its one unread line
before finishing, updating a claim the task didn't create without asking and listing it in the reply
("Also updates …"), the Agree step when align is on too, drafts and promotion, the spec writer (a
helper, set in the profile's Spec writer row, which the spec gear opens for the profile this chat's
helpers run on; with none, the session writes the spec itself), what workers get (and the claims a
finished worker's changes landed in), and project coding sessions. It explains how to find a promise
by its decisions or named tests, read current choices and their replacement history, and distinguish
a recommendation's rationale from a supplied choice reason, including when the agent chose. It
explains the finishing review before landing: ask first about pre-existing drift, flag a shortfall
against agreed behaviour and keep the reason for a change separate from the finding. It describes
Session detail → Spec: what needs you first, then each branch's promises with their state in words,
then what was only read. For work with an agreed list it adds how far the work has got, what you
agreed, who has each promise and what they recorded as finished, how the wording moved, the end
check with its progress bar and when there is none, its groups and who signed each promise off, then
the two optional steps apart from the rest, the differences (read there and answered in the chat)
and their fixes, how far a change you asked for got, every round of it, what shows when a draft's
own file is missing, that work made official without a merge queue reads Landed once it is on the
default branch, and what a reopened chat still shows (§app.subagents-pane/spec-tab-work). There,
**No wording change needed** requires a review; changing the promise or implementation calls for a
new one. The review neither promotes a draft nor blocks landing (§app.subagents-pane/spec-tab). It
has a section on how spec mode keeps what the user agreed (§tools/spec-agreed): that the check is
one review for each changed promise and each agreed line, and one of the whole journey, by reviewers
who built none of it: one for small work, a review team for more, never the chat that built it, and
what matches, differs and couldn't check mean; that a chat taking over work that is already built
has it reviewed before changing any code, whatever the reports say; the user's own request wins (if
they asked to see differences before fixes, everything goes on the card and nothing is fixed
automatically). Otherwise, **Only after the check has reported:** the chat fixes any difference that
only misses an agreed line and can simply be fixed (restores agreed behaviour; no trade-off, lost
feature or cost); **Not simple, so on the card:** it changes how saved data is kept, rebuilds a page
or flow, or removes something that was built; if unsure it is simple, it goes on the card. The
reviewers still report every difference (simple or not); someone other than the fixer reviews a
fixed promise again before done, and the chat says in its reply what was built and what it changed
back in a "Fixed back to what you agreed" list distinct from Choices made, naming in a few words any
reason a worker's report gave for building the difference; the card then carries only differences
that cannot be met, would cost something, or need the user's choice between what was agreed and what
was built. The agreed list (the `Replies are message ids in chat ...` header may appear again, each
one applying to the lines below it until the next, a chat taking over from another adds its own
header before its first new line, and a list that passes between chats is checked against each
chat's own messages) and what "You accepted" means, what workers are given, when a worker stops and
asks, the card of differences, which also carries the choices made (a difference from an agreed
line, or a promise reworded unasked, becomes a question on the card; a change to a choice left to us
is not an agreed line and belongs under Choices made, with no card question), what was reworded and
what wasn't checked, what each answer does, that each differing promise says what was built, that
the chat marks the branch done in the reply that shows the card, with Sova's own counts of what the
review found, that a difference left open stays on the promise's record and lands with it, and that
the project's Spec page then labels the promise until it is settled; that the card is optional and
never marks the chat as waiting for you; that the chat acts on the answers only once every question
is answered or the user says to go ahead with what they answered, an answer given after that waiting
in the same way (on the differences card a bare go-ahead accepts nothing — it means go ahead with
what was answered, never taking all recommendations unless the user explicitly says to accept them
all); that a change is fixed, its promise reworded to what was agreed and then reviewed again by
someone other than the fixer, that one that still differs comes back as a second round of the same
question, and that the branch is marked done again; that landing with the card open applies no
answer, which the reply says when some weren't acted on, and what is answered after it is done as
follow-up work that lands only when the user lands it; what the reply carries when there is no card,
that **End review** is a normal per-computer setting on by default (Settings, not Experimental)
covering the end check and card, that with End review on Sova refuses the done mark until the review
has a result for everything, only with spec mode on and a draft holding both an agreed list and its
first wording (drafts without both, documentation-only drafts, work exempt from drafts and chats
with spec mode off are marked done as before), what counts as landed, after which a draft needs no
review, and that making it official in its own branch doesn't, that a line agreed after a mark is
reviewed before the next one, also where the work landed in between, and so is a change made after
the landing for one of its differences, while any other later commit asks for no review, that a
running chat is told of a change of that setting and one that had spec on from its start sends its
conversation again once, that it also refuses an agreed list that can't be gone through line by
line, that a mark covers only the work that was there when it was given, that with End review off no
review is required and the chat is not told to run the end check or show a differences card (it
compares affected promises with the code through the normal `spec_review` path; the agreed list,
first wording, worker hand-out and reports still run, and the agreed-list paragraph including the
read instruction beginning "Before code for a behavior change, or before checking or finishing work
that has an agreed list, read ..." and "A small change is one line" stays), that Land is always the
user's and differences not settled yet never hold it, and that what is kept beside a draft never
counts as uncommitted files.

## §site.docs/design — Lookbook (`/docs/modes/vis/lookbook/`)

The Lookbook (§chat/design-mode), part of vis, in the order a person meets it: what it does (labelled
one-page prototypes from hidden sessions on several models, drawn live on a card and in the Gallery
tab, the main chat staying out of the work and reading a page only when asked); how to get one: with
vis on, ask for a Lookbook, by name or in words that plainly mean it (an ordinary ask to sketch or mock up gets a quick drawing
instead), never for workers; a run, from Lookbook · Setup (what to design, shown in two lines and
changed in its editor with Save; models under one closed Models row, by provider with the Creative
Director dropdown, only providers that can run now, Hide and Show for providers you keep off, and
each designer's effort, none picked for you, with one menu that sets every ticked designer at once,
Start waiting until each has one, and counted in the estimate; styles in their 5 families, none
ticked unless you named one, and the 12 layouts, Pair Up or Every Mix, the batch size, asking first above 12 designs and with no maximum
(§chat.design-mode/launch-limits); asking the main chat to
change the open card, the latest change winning the whole card, and which pictures it may add from
where, §chat.design-mode/setup-card, §chat.design-mode/model-picker, §chat.design-mode/own-images)
through Start Creative Director and Lookbook · Brief to Start, the Models, Style and Layout rows
staying on the card to change while the brief is prepared and on the brief, and read only once the
designs run, each designer's effort shown beside its model, with the brief's **What Was Handed Over**
list of what the Creative Director and each designer were given, in two groups, each item by name and,
where Sova measured one, its size, opening read-only as it was taken; written files handed over by path
from the places pictures come from, shown on the card's Material line by name and size and copied as
they stand when attached, each file whole in every designer's first message after the Full Prompt, the
Creative Director told each one's name, size and path to read before it writes the prompt
(§chat.design-mode/setup-card, §chat.design-mode/brief-start); how a link is used; how skills reach a run (only the skills you name, by
name or by folder, with nothing loaded by itself; shown on Setup and, when you named some, on the
brief's Design skills line; the Creative Director choosing which reach the designers and reading
files you point it to, its brief saying which file covers which part of the page, and designers
reading only inside those skills, SKILL.md first and any other file at any point, the tile saying
Reading the design skill meanwhile and a page already on the tile staying on show; asking your chat
to add or take off a skill until Start on the brief, Sova telling the Creative Director itself, the
brief's Design skills line and estimate following at once and Start waiting while the Creative
Director takes the change in, a late skill not found reported by your chat,
§chat.design-mode/skills); a Screenshots section on pasted screenshots (only your own
images can be one, the helper marks the kind and you can change it; up to 8 measured colours as
swatches with hex values; words for designers drafted by a helper, tuned by the Creative Director,
yours always winning; Rebuild This Screen or Just Its Feel before Start, a designer that reads
pictures getting every kept picture with no count limit (a Just Its Feel screenshot with the
Creative Director's note on how to use it, and only a rebuild with a screen to rebuild), the size
guard sending the last ones in words only and the brief's line saying how many go each way;
pictures added after Start going only to the designs named; every designer gets the words, and a
screenshot is never put in the page, §chat.design-mode/own-images,
§chat.design-mode/brief-start); and working with designs: statuses and cost, every design
starting at Start and only a provider's At once limit making one wait, its tile naming the provider
and its use (§chat.design-mode/design-sessions), a provider with no number having no
queue, so a rate limit may fail some designs, and a design that has waited more than 2 minutes ranking
equal to your own chats on that provider, so a large Lookbook can hold up messages you send there
(§app.provider-limits/queue), a page
being written (in one go or in steps, as the designer chooses, adding to it, changing an earlier
part or reading it back, the tile following what it has written and redrawing in place when an
earlier part changes, keeping the old picture until the new one is painted, and Sova checking the
page at hand-in and sending it back to be fixed if something is wrong,
§chat.design-mode/building-in-steps; a designer cut off at its model's output limit, the most one
reply may write with thinking included, saying so, before the page or partway through it, with the
limit and the effort it ran at, its fixes and a Retry running at the effort you picked, which Sova
never lowers, §chat.design-mode/failed-designs), Google Fonts only, Open and Chat (changing a design by telling it in its chat, an
ended session starting again from its saved page; on a phone the chat folded to a bar with its
latest message, one tap away, §chat.design-mode/chat-placement), More with Stop and Remove (a stopped design's
still and Start Again, the folded Removed section and Restore, §chat.design-mode/stop-remove), the
Creative Director (its section's Chat with the Creative Director, designs made from others on any
allowed model, stopping or removing only when asked, its chat listing what each design was told,
§chat.design-mode/prompt-history), and reads by reference (version, versions, size and saved
path, never the page; any version or a picture of any view, §chat.design-mode/version-reads,
§chat.design-mode/views). It
ends with how long designs are kept and that they aren't on share links. The page calls the run's
lead session the Creative Director throughout (§chat.design-mode/creative-director).

## §site.docs/vis — Vis (`/docs/modes/vis/`)

The page's catalogue includes tool-backed Tours (§app.tours/authoring), distinct from drawing fences: ask in chat, clarify audience and intended understanding, approve sources, dry-run, record desktop and phone, inspect the overview and suspicious captures, and present only a complete checked edition. It explains reviewed expiring edition-pinned links and hand-off availability; ordinary tour tools require vis on, not align's Visuals alone, while hand-off scoped presentation remains baseline context. Opening a message never records. The catalogue also lists the tool-backed Lookbook, which opens only when you ask for one, and links to its own page (§site.docs/design).

The vis minor mode: the drawings the agent can put in a reply, where they render, and what is never
trusted from the model. An Examples section at the end, which the kinds section points to, shows
one example of each kind (§site.docs/vis-examples).

## §site.docs/vis-examples — The Vis page's examples

The Vis page shows one example per kind the registry lists (`flow`, `state`, `sequence`, `layers`,
`tree`, `chart`, `timeline`, `steps`, `wireframe`, `matrix`, `code`, `svg`, `html`), each as its
`vis <kind>` block's source followed by its drawing. The drawings are Sova's own figure and Views
rendered to static HTML when the examples are generated (`pnpm run vis-examples` in `site/`), with
a copy of the vis styles scoped to the examples, so the page matches the app, runs no script, and
follows the site's light/dark toggle through the same tokens. Every example parses with no
warnings, or the generator fails, and it writes the same bytes on every run. A kind that lays
out for its pane's width (flow, state, sequence, chart, matrix, steps) is drawn for the docs column and
for a 320px phone, and the page shows the one that fits its figure's width. Interactive parts
show their first state and do nothing: a sequence's **Step Through** button is disabled, and a
flow's or state machine's shapes are not buttons and pick nothing. A `vis
svg` example is drawn in place, as its frame would show it; a `vis html` example shows only its
source, with a line saying that in the chat it runs in a sandboxed frame. A changed kind, View or
style reaches the page only when the generator runs again.

## §site.docs/project-modes — Project modes (`/docs/modes/project-modes/`)

Writing a project's own minor mode: the `.sova/minor-modes/<id>/` folder and its `MODE.md`, which
checkout a chat reads it from, the instructions and reference files, declaring a tool and the
program it runs, declaring a command (run from a checkout with `node scripts/sova.mjs run
mode.<id>.<name>`, never the installed `sova`, §app.commands/cli) and a hook (what runs after a
reply, its event and environment, its bounds), approval and when it is asked again, that only your own click in the mode menu or the Overseer's turn-on approves a tool, who
approves hooks, the copy a chat keeps once a mode is on, what
workers get, the menu's states, turning one on from a terminal, what makes a folder broken,
the modes an extension brings (where they are listed, their approval, what an update, turning the extension off or removing it does, and
which mode wins an id, §chat.mode-menu/extension-modes), and one worked example of a mode with a tool, a command and a hook.

## §site.docs/worktrees-and-changes — Worktrees and changes (`/docs/worktrees-and-changes/`)

How a session keeps track of the git worktrees it works in (where workers may start, merging and
cleaning up, Land only where the project's queue is set up and on, Land All and Land All in Order
for the branches Ready to land, and the project modes a chat in a worktree reads), and how you read what changed as
numbered steps.

## §site.docs/needs-you — Needs you (`/docs/needs-you/`)

The sidebar list of sessions waiting on you, the Overseer's attention digest, and the same news as
phone notifications, with their settings. The list starts collapsed to its heading and count, and each
row is one slim line, its title then its place, with no colored state word. A worktree ready to land is a quiet mark, not a row: it lands
once you press Land or type "land it" in its chat, through the project's merge queue, where that
queue is set up and on.
A card of differences is optional and never puts a chat in the list.

## §site.docs/overseer — The Overseer (`/docs/overseer/`)

The session that reads every other session and acts on them through Sova: what it is, what it may
do (organizations and cross-host links included) and when it asks first, the files it writes only in
turns you start, its memory switch, its notes, ideas and to-dos, and its settings. Its news of branches
ready to land points to Land; it never lands a branch itself. When it turns on a project's own mode, that
counts as the approval of the mode's tools and commands, never its hooks.

## §site.docs/chats-folder — Where your chats are kept (`/docs/chats-folder/`)

A Features page: each new chat's home holding everything that is its own, and chats from before
homes staying where they are; which chats get a home and that their helpers write into it, the
exceptions; no file in pi's sessions folder, so pi's terminal resume doesn't list them; only Sova
writing a home's records, the shared folder the exception, and a home staying until your Delete; the
Chat homes switch, on by default; the Chats folder's default place, the row and Change…, the move
dialog (an empty or new folder or a new `sova-chats` inside, counts and free space, the live-sync
warning), what refuses a move, everything stopping while it runs, each file checked before the one
switch, Cancel Move and Resume Move, the old folder kept; a missing Chats folder said, never a short
list; a folder the environment sets can't be changed; only your own click; archived chats indexed
for search and compressed when you archive them, kept in the Archive marked Compressed, still opened
and read as any archived chat without unpacking, every change refused, Unarchive unpacking one
checked or leaving it as it was, still found by the Overseer's search, with no switch to turn
compressing off, and Clean Up's Compress; the change log keeping a long list cheap.

## §site.docs/scratch-sessions — Scratch sessions (`/docs/scratch-sessions/`)

A Features page: a scratch session as a throwaway chat in an empty folder of its own, a chat like any
other while it runs; Create Scratch Session beside Create Session, ignoring the folder, only while
the Host is this computer; `/new` in one, Run Again, a playbook in a new chat and a fork each giving
another scratch session, a fork in its parent's folder; every new one starting in normal with align
and spec off, the rest from the profile, and no save into the profile; the Scratch region under
Folders, its one place in the list, Needs you, Recent and search still showing it, the Scratch
chip; joining a group like any other session, listed there and still in Scratch; its folder never offered back as a folder or project; never archived, Delete in Archive's
place, a group's workspace included, and no Transport; Delete at once with no confirm, what it removes, said only once
done, refused while the agent or a helper works or a terminal holds it; Delete All… with its confirm,
the ones in groups going too and counted there, and what went and stayed; nothing deleting one on its own but your own Clean Up.

## §site.docs/web-search — Web search (`/docs/web-search/`)

A Features page: Search and Read, the two tools Sova serves itself in place of the old add-on, for
every chat and worker whose profile keeps Web, outside the chat's sandbox, and look-alike web tools
(Omarchy's `web_search` and `web_fetch`) never given to a new chat, the terminal's pi keeping them; Search's list, Exa first
and the local search service when Exa can't, the plain reason when neither can; a researched answer
on request, sources required, Claude on this computer's logins then OpenAI on the ChatGPT sign-in;
Read by what a link points at (a page, a PDF, a YouTube video's captions, GitHub, an image, anything
else refused), a refused or textless page failing with the fix the chat tells you (switch the local
service on, or why it isn't running), missing helpers named, long pages in parts and find, public addresses only; web text
fenced as untrusted and Sova's own lines unforgeable; one deadline per call and Stop; the local
search service (off until turned on, built here, started on first use, never in the way, local and
locked down); Settings → Search's switch, state, engine, sources and helpers; chats from before
keeping their tools, a look-alike they started with included.

## §site.docs/transport — Transport a chat to another device (`/docs/transport/`)

A Features page: Transport… sending a whole chat (home, code with unfinished changes, team) to
another of your devices, Copy and Move, the original running until the destination proves it opens,
never on two devices; where it starts and that only your click on this device's page does, the
one-time ticket and the destination's own sessions grant; what refuses it; the dialog (Move or Copy,
device, folder, what travels, private files git ignores and large new files, what stays here, what
that device still needs and the agent's model, the project coming from this device when that device
can't clone it); Safe Transport or Interrupt and Move for busy helpers; the steps it follows, the
Sending meter and the chat header's line; the Transport agent (setup checks first, only the
project's build tools, its sandbox and the PATH left read-only, its card and Open Agent Chat, once
per device); a Move's switch and arrival; the Moved row, the read-only safety copy and the
worktrees packed into it and removed, the ones that stay; Move Back for 7 days with no turn there,
Copy Back after one, the safety copy compressed after 7 days; a Copy as a new chat with its own idle
team.

## §site.docs/playbooks-and-schedules — Playbooks and schedules (`/docs/playbooks-and-schedules/`)

Running a playbook from the composer's Playbooks dialog, which lists the project's playbooks first,
then your own, then Sova's in a section folded until you open it (open by itself when nothing is
listed above it); the Context audit playbook Sova ships (§chat.playbooks/context-audit), in a line;
a project playbook's schedule: who fires
it, its triggers (times, intervals, `claude-limit-reset`) and their limits, and approving or revoking
it (in the Playbooks dialog, or in the Overseer's Approvals & Schedules). A schedule never turns on a
project mode.

## §site.docs/phone — Check in from your phone (`/docs/phone/`)

Reaching Sova from a phone over the tailnet or a network trusted on the Access page, pairing it with
a one-use code from a QR that points at the address picked for it (and what a phone misses at a
trusted network's plain http address), installing it as an app, and following sessions that are
open in a terminal.

## §site.docs/change-direction — Change direction (`/docs/change-direction/`)

Rewinding to before a message, regenerating a reply, forking from a reply, steering or stopping a
running turn, and switching models mid-session (favorites and the saved default).

## §site.docs/install — Install (`/docs/install/`)

Installing Sova on a Mac or Linux machine with one command and no Node needed: the one list of
what it adds, the one yes and the one administrator password, the switch for each question and
the unattended form (`curl … | bash -s -- --yes`) with its exit codes, the plain output and the
install log; its options, starting it and opening it unlocked, the pi extension links (no `mode` link, and one an older install left removed; a leftover link into another copy of Sova repointed, anything
else kept and named; Sova's own chats run their own copy's extensions whatever the links say,
§app.installer/pi-extensions), the app-launcher entry that opens it in its own window (on macOS, an app of its own with its own
Dock icon and no title bar), the access token,
the login service, running the installer again and the self-update from Settings it points to
(§site.docs/updates), removing it (the service, the extension links,
the install, the launcher, the app entry and its browser profile, with on macOS the browser's
launcher for the app, and optionally pnpm's store and
cache), and Claude Code, which the list offers to install.

## §site.docs/fireworks — Fireworks (`/docs/fireworks/`)

Using Fireworks' open models with your own key, in Features: why Sova checks a key's models instead of
trusting a list (accounts limited by region, an admin or a plan), and that it covers Sova's chats and
workers, not pi in a terminal; the Fireworks tab in Settings → Accounts (the chip, the masked key and
its buttons, the last check with Test, the line about its models, the US-only note) and which key is in
use; which models are asked about and how (one empty request per model, nothing from any chat sent, no
promise about what Fireworks counts or bills), and what usable, refused, not found and no clear answer
each mean; US-only accounts sent to Fireworks' US address by themselves, and US versions' names; when
it is checked (a changed key, daily, Check Now), that a check takes effect at once with New marks, that
a new key inherits nothing, the offline switches, and what a failed check, a refused key and a key that
can use no model show; the Fireworks group in Settings → Models (the check line with Check Now, the
usable models' switches, Not available with this key, Couldn't be checked, search); the same list in
every chat and worker, readable names, a chat on a model no longer offered or with no key left, pricing
by the version asked for (linking to §site.docs/usage); and hand-written `models.json` models and an
add-on that registers Fireworks.

## §site.docs/memory — Memory (`/docs/modes/memory/`)

The memory minor mode: what it does and that the transcript never changes, turning it on from the
mode menu, the two types (UniiChat, credited to Victor Taelin with a link to his design, and
zoomable compaction), the Memory type panel (new chats' type is `mode.json`'s; the mode menu no longer saves it), the `zoom` and `date` tools,
updating, preparing and problems, rewind and fork, the Session pane's Memory outline, Settings →
Memory with each type's summary size and its help, where memory can't be on (the terminal, workers, coding sessions, session
profiles), and the overseers' own switches, on by default.

## §site.docs/updates — Updates (`/docs/updates/`)

Keeping Sova current, in Setup after Install: running the install command again and how the
`stable` tag moves, pinning with `SOVA_REF`, then Settings → General's Updates · this machine: what
runs and the kind of copy, the source (stable, master, a specific release or a branch), checking and
what a check finds, Release Notes in the reading window, the dot on Settings, upgrading with the
previous version kept until the new one answers and put back when it doesn't, the quiet "Upgraded
to" line a successful upgrade leaves, Upgrade automatically, holding a chosen release (the Release
list and which releases it offers, the "Holding" line with no dot, Upgrade automatically off while
you hold, what happens when the held release is withdrawn), going back to an older release (only on
an installed copy; a developer copy goes back with git; the settings copy saved first and where it
is, the notes of the releases you leave, that settings newer releases saved may not be read, and a
release whose installer can't take this copy's options being refused before it starts), the banner a page open across an upgrade
shows ("A newer Sova is available.", mesh or not), and that only the operator can update.

## §site.docs/create — Create (`/docs/modes/create/`)

The major mode for configuring and extending Sova, in the Modes group's Major subgroup: that it does
everything Delegate does and shares its settings, strict included; that it never changes Sova's own
code and starts from what you need; the table of contents; where it is offered and what a chat that
can do less says; cards, Land and your OK, and which one a change takes (Land only where the project's queue is set
up and on; with none, or with it off, the chat names a finished branch and merges it when you ask); what Apply means and what
only you can do; choosing it per chat, and why no default holds it; new tools; when a change appears,
and what spreads to your other computers; and the limit of the check that keeps its entries complete.

## §site.docs/extending — Extending Sova (`/docs/extending/`)

The front page of the Extending group: every way to make Sova yours, by what you want to do, in the
order and words of Create's table of contents, each linking to its guide or naming the screen. It
says plainly what has no supported way today, and what is nearest.

## §site.docs/project-definition — The project definition (`/docs/extending/project-definition/`)

`.sova/project.json` as a whole: services, ports, setup, data, tests, share endpoints, deploy recipes
and the `release` and `merge` sections, what each is for, what a change to each needs, and how to check one.

## §site.docs/card-types — Card types (`/docs/extending/card-types/`)

A project's own transcript cards: the `.sova/cards/<name>/` folder, what a view can do, trust, and when
a new or changed card reaches a chat.

## §site.docs/drawing-kinds — Drawing kinds (`/docs/extending/drawing-kinds/`)

A project's or an extension's own drawing kinds: the `.sova/drawings/<name>/` folder, how a chat learns
one, and when it reaches a chat.

## §site.docs/automation-files — Automation files (`/docs/extending/automation-files/`)

`.sova/automations/<id>.json`: what one holds, how it differs from a playbook's schedule, what it can
and can't name (Create among them), what it starts in when it names no mode (the modes you saved, else
normal with no add-ons, for new users too), approving it, and when it runs.

## §site.docs/scripting — Scripting Sova (`/docs/extending/scripting/`)

Driving Sova from your own program: the commands with `node scripts/sova.mjs` from a checkout, and
that the installed `sova` launcher runs no commands (it starts the server); the token; the event
stream; sending to a chat and raising a card; who ran what; and what no script can do, the
approvals only your click passes among them, and how far that holds.

## §site.docs/extensions — Sova extensions (`/docs/extending/extensions/`)

What a Sova extension is, in Extending, and where to learn to build one; adding one from a folder in
Settings → Extensions, the description file and the plain reasons a folder can't be used; the review
before anything is on (the exact program running as you with no sandbox, its page on Sova's address,
its cards, commands and Overseer offers, the rules it needs, what was left out); each row's one state
and what it offers; approval following the code, Changed within seconds of an edit, and data and logs
never asking again; an entry added outside the tab waiting for you, and existing ones approved once
at the first start; only your own click adding, approving or removing; the program Sova starts,
restarts at most 5 times a minute and logs, which keeps running through a restart or stop of Sova,
and is started again when what Sova started it with changes; an extension as a guest with a name badge
that can never act as you; what one can put at the top of the session list, and how Sova says what its
filter hides (§app.session-list/extension-filter); the labels one can show on session rows and in the
open session's head, and the switch that hides them; and other computers' extensions shown but not
installable from here.

## §site.docs/add-ons — Add-ons in a Sova chat (`/docs/extending/add-ons/`)

Which features of a pi add-on work in a Sova chat and which don't: tools, commands, events, providers
and dialogs; what reaches workers; when an add-on reaches a chat; and that enabling or disabling one
is done in a terminal (`pi config`), not in Settings → Extensions, which lists Sova's own extensions.

## §site.docs/mcp-servers — MCP servers (`/docs/mcp-servers/`)

What an MCP server gives a chat; adding one in Settings by address, command or a pasted entry; what
each row's state means, and Check Again and Sign In, from a phone too; why a server you didn't add on
the page waits for you, and that any change asks again; saving a secret; a project's `.mcp.json`, and
that each worktree's copy is approved on its own; what a server costs in tokens and the switches that
trim it; workers and profiles; and what the sandbox and remote chats change. It says a server stays
on its computer, and that chats don't ask before a tool runs.

## §site.docs/context-files-and-skills — Context files and skills (`/docs/context-files-and-skills/`)

In Features, after MCP servers: what a chat loads from its folders, context files and skills; one
switch per item and one per group on a new chat's list, the project's Context Files and Skills cards
and a folder's list, kept per project, and that only new chats change; Undo after a group flip; a
skill known by its place, not its name, and sized by its description; the Sova-wide switch "New
context files and skills start on", and while it is off an item you haven't set is off and marked
New, with nothing waiting for you; Changed since you turned it on, and Accept Change; each chat's
list fixed at its first message and shared with its workers, and the transcript line for an item
found later, with Turn On; who may turn an item on, only your own click; a folder that isn't a
project and the Overseer's folder; and the Context tab's figure of what a chat loaded from each
skill, and its Everyone view of the skills a chat and its workers opened.

## §site.docs/themes — Themes (`/docs/themes/`)

Settings → Themes, in Features: Light, Dark or Auto, and Auto following the system setting at once;
the two lists, Dark theme first in every mode, each heading saying when it shows; a pick applying at
once in the list that's showing and waiting in the other; the choice kept per browser, painted before
the first frame, followed by other open tabs, and a theme picked before two lists carrying over; a
theme of your own as one JSON file in the themes folder (its base, vars and colors), appearing
without a restart; a file Sova can't use staying in the list with its reason; a pick that goes away
falling back with a notice; the Text and Code fonts, Theme default and Use Theme Fonts, and Text size;
and the `?theme=default` reset.

## §site.docs/merge-queue — Merge queue (`/docs/merge-queue/`)

Which projects have a merge queue and that, while it is on, it is the only way a branch reaches
their main branch; that Land, Ready to land and every prompt to land show only where the queue is set
up and on, and everywhere else a branch keeps its state, facts, summary and Review Changes; turning a
project's queue off and on (Turn it off: kept on this computer, a confirm when branches are in line,
which are all removed with nothing deleted, never queued again on Turn On);
the two ways to land a branch (Land, with its menu, and "land it" typed in the branch's own chat,
your own words only) and what Land refuses; one branch at a time in approval order; the two orders,
let others pass (Land, a plain "land it": a branch sent back rejoins the end and the rest go on) and
strict (Land in Strict Order, "land it in strict order": nothing approved after it starts until it
lands or you remove it, the line reading Holding, its card and row "Holding: {n} approved after it
wait", Strict order shown on it at all times, Remove from Queue freeing it, one notification after
20 minutes), with no project setting; several branches from one message, queued in order or any
order as one set, whole or not at all, which their chat may reorder among its own places; Land All
(N) and Land All in Order under a chat's worktrees once 2 or more are Ready to land, the ready ones
listed in the order they would land, one confirm with arrows to rearrange, the order in one line and
the ones left out with why, all or none, your own click only; and
the landing order each card and Worktrees row shows; the merge in a
copy, the checks, the optional review and landing exactly the tested commit, or a pull or merge
request; the branch's card in its chat; whose failure a red check is; that one Land stands while the queue
sends problems back to the branch's chat by itself and the chat's checked fixes go back in line,
up to three tries; the requests and the chat's Fixed, Needs you and Can't answers; each decision
that waits for you (Behaviour differs, a question, Can't tell whose failure, Out of tries, a fix
that needs your OK, Drafts changed) with its answers, from the card's buttons or the chat's message
box; the Merge Queue tab; dry runs of a branch that changes the project's pipeline settings, in a few
lines linking to their own page (§site.docs/dry-runs); the merge thread and the queue's own chats;
setting it up and
Settings → Merge Queue, linking to its own page (§site.docs/merge-queue-settings); each run's page; the freeze while a release is open; the private names
and secrets scan and its three settings, names and secrets, secrets only or off (§app.merge-queue/scan-setting). Screenshots of the Merge Queue tab, a run's page and the branch's card in its chat, once captured.

## §site.docs/dry-runs — Dry runs (`/docs/dry-runs/`)

In Features after Merge queue, the in-app explainer's text in full (§app.merge-queue/dry-run-explainer):
what a dry run is, why it differs from running the tests (a landing uses the main branch's checks, so a
new or changed check is proved before it judges every branch after it), which branches need one and
that each new commit needs a new one, and what it costs (only the new or changed checks and the setup
steps; the merge copy is shared, so landings wait). Then what the user sees and does: the reason each
branch's row gives ("Needs a dry run: adds the merge check …") and each state's words; that Land runs
it first and then lands by itself; Run Dry Run, Run Dry Run Again and Stop Dry Run; a dry run shown on
Checking now, the Dry runs tab, the branch's rows, the landing bar and its run page; the comparison
with the main branch for a check that fails, and that a failure the main branch shares is never the
branch's to fix: the dry run stops and asks you (Fix, Fix in New Chat, Run Dry Run Again, Land Anyway); Fix and Fix in New Chat, and that the chat explains and proposes, then waits for you;
and that a restart shows a dry run stopped. Its words say "dry run", never "trial". A screenshot of
Checking now during a dry run, once captured.

## §site.docs/merge-queue-settings — Merge queue settings (`/docs/merge-queue-settings/`)

Settings → Merge Queue, in Features after Merge queue: how it opens (Queue Settings, the picker, the
project's Settings tab row); each row's tag (Project file, This computer, Set by Sova) and that the
project-file values are read from the main branch, not the folder; the groups (Landing, Checks with
reuse of passes, Before the checks, Review, Merge thread, Request, Where it checks) and Open Folder;
what can be changed there (how it lands and where it is kept, the two models, push, review, each
check's time limit, reruns and when it runs, reuse, and the scan for private names and secrets with
its three positions, where it is kept and Clear Override, §app.merge-queue/scan-setting) and that the rest changes in a branch; saving
(a computer value at once; a project-file change gathered, confirmed and saved as one commit on the
main branch, unchecked, pushed with the next landing; waiting for a running branch or an open
release, with Cancel Save; blocked by an uncommitted edit; never dropped silently; a request or
pushed branch on a project that lands on its host); Initialize on a project not served yet; the
head's on/off switch, tagged This computer, and the settings shown read only while it is off.
Two screenshots of the tab: its top (Landing, how it lands) and its Checks rows.

## §site.docs/release-settings — Release settings (`/docs/release-settings/`)

How a project releases, in Features after Releases: that releases have no Settings tab and their
settings live in the project's files, landing through the queue, with the Release Note the one kept
outside them; Set Up Releases writing both; the `release` section's keys with what each says and its
default (playbook, tag, scheme, channels, commit, checks, quietMin), that no key names a remote and
when Publish pushes, a file that doesn't read stopping releases, and a change counting from the next
Start; the playbook's `release.json` steps (id, label, phase prepare/check/after/withdraw, the
`commit` step, `held`) with Sova's own two steps and Sova's method beneath the project's playbook;
that releases need Merge locally and what waits while one is open; the Release Note. It has no
screenshot: no screen shows these settings.

## §site.docs/releases — Releases (`/docs/releases/`)

What a release is and isn't (not a deploy); that a release needs the project's merge queue on, and
the switch can't be turned off while one is open; the release playbook doing the work in a release chat and
Sova holding what can't be undone; Set Up Releases; Start Release and the frozen merge queue; the
steps and their states, Continue on a held step, Retry Step, the quiet warning; the release checks
and that nothing overrides a failed one; Publish, all or nothing, Publish failed and Retry Publish;
Cancel Release (one press before the release commit lands, one confirm once cancelling would revert
it); after-publish steps and Plan Deploy of a release; Withdraw and the numbered tag that
never moves; the release power and the Project Assistant's ask; the history on the Releases tab; a
link to its settings page (§site.docs/release-settings). Screenshots of the Releases tab's history and of
a release in progress (a held step, a failed step, Publish waiting).

## §site.docs/usage — Usage and costs (`/docs/usage/`)

What Sova counts, in Features: every model call on this computer recorded once when it ends (main
sessions, workers at any depth, one-shot side calls, the Overseer), priced at each provider's API
prices from models.dev at the price in force at the call's time, a model with no price counted but
unpriced and a local model free; that these figures are not the bill. The Agents page's Costs tab:
range and filters, the four stat cards and the cache hit rate, cost per day, the provider, kind,
model (with where a model's cost went) and project tables, top sessions, the prices line and Refresh
Prices, and that it counts this computer only; today's spend in the Agents page's head. A project's
Cost tab: the total as of its count, who started what, the most expensive sessions, the breakdown by
kind and model, and its notes. A session's Usage tab: its spend, by model and where (main thread,
side calls, subagents). The Agents page's Time Spent tab: range and project, the four headline
figures (You, Agents, Agent Hours Per Your Hour, While You Were Away), hours per day, Your Time,
Your Messages, Agent Time with Waiting On Workers apart, By Project and Top Sessions, that it counts
this computer only from the day each kind of time was first recorded, and that a deleted session
keeps its hours. The Usage page: one card per provider, each window's share used, reset, pace,
run-out and last week, a Claude account's logins, a balance for prepaid credit, how it stays fresh
and Refresh Usage; the glance at the foot of the session list. Screenshots, from the live app with
real figures: the Costs tab's top, its By model table, a Claude account's limits and a project's
Cost tab.
