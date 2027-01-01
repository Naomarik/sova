# Modes

> **No pi extension.** This folder holds the mode texts, shared rules and settings files that Sova's own mode
> engine runs in every Sova chat and worker (Sova's `server/modes/`). It has no `index.ts`: pi never loads it,
> `install.sh` doesn't link it, and a plain pi terminal has no modes and no `/mode`. Sova reads this folder from
> its own copy of the code, whatever the pi folder links to.

A **per-session** major mode: **normal** (pi as usual), **create** (below), or
**delegate**, where the main agent becomes an orchestrator and routes work
to background workers through the `subagents` extension (and `claude-code`, for
Claude workers). Delegate sorts work into four **profiles**, each routed to one
configurable worker — backend · model · effort — with an optional fallback:

| Profile | Covers | Default worker | Default fallback |
| --- | --- | --- | --- |
| **Planning & specs** | Non-editing design: plans, specs, architecture, and any investigation that feeds a design decision | `claude-code` · `claude-fable-5-2` · `medium` | `claude-code` · `opus[1m]` · `high` |
| **Investigation** | Focused read-only research or diagnosis of a specific question, with no design to settle | `claude-code` · `opus[1m]` · `low` | none |
| **Routine implementation** | Mechanical, well-specified, low-risk changes | `claude-code` · `opus[1m]` · `low` | none |
| **Complex implementation** | Ambiguous, cross-cutting, or high-risk changes | `claude-code` · `opus[1m]` · `medium` | none |

The defaults: fable/medium planning with an opus/high fallback, opus low for
mechanical work and medium where precision matters. Investigation is
deliberately conservative: read-only work on the same model as implementation,
at its cheapest effort.

- The orchestrator picks the profile by the work, not the cost: investigation
  that feeds a design is **Planning**, not Investigation; unsure between
  Routine and Complex, it picks Complex.
- A user's explicit choice for a task (backend, model or effort) wins over the
  profile. The model policy (`model-policy.json`) still applies at spawn: when
  it refuses a model the user named, the orchestrator looks the user's words up
  again in `agent_models` (which lists only allowed models); exactly one allowed
  match runs and the user is told which copy, several or none are asked about.
  A profile's own routing keeps its fallback-or-ask rule. A model the policy
  refuses is never named in the agent's instructions: a turned-off fallback
  reads as none, a turned-off primary as turned off in the user's settings.
- The main thread stays the only voice to the user and **verifies every worker
  result** (reads diffs, runs tests) regardless of worker effort.

Simple questions, command runs, and trivially obvious one-line fixes stay with
the main thread; anything that would normally need a subagent or non-trivial
edit goes to a worker. `subagents` must be loaded, and `claude-code` for any
profile on that backend; no changes to pi and no Claude plan mode are involved
— workers keep their usual permissions, so "Planning and Investigation don't
edit" is a prompt-level rule the orchestrator checks.

## Usage

A Sova chat switches modes from its mode menu; typed commands reach the same engine:

| Command | Effect |
| --- | --- |
| `/mode normal` · `/mode delegate` | Set explicitly |
| Sova's mode menu, or `/mode create` typed in a Sova chat | Picks **create**, per chat (see **Create**) |
| `/mode sync` | Change nothing and say nothing: keep this session's mode block in the prompt whoever starts the turn (see below) |
| `/mode strict on\|off` | Also remove `edit`/`write` from the orchestrator while in delegate or create (off by default) |
| `/mode subagents <profile>` | Pick this chat's subagent profile (by id or name; `off` for none) |
| `/mode align [on\|off]` | Toggle (or set) the `align` minor mode |
| `/mode spec [on\|off]` | Toggle (or set) the `spec` minor mode |
| `/mode project:<id> [on\|off]` | Toggle (or set) one of this checkout's project minor modes; the bare `<id>` works when no built-in has that name (see **Project minor modes**) |
| `/align on\|off` | Toggle align |
| `--major delegate` | Start that launch in a mode (not persisted; Sova's launch and worker flags) |
| `--minor align` | Start that launch with these minor modes on, comma-separated; `none` clears them (not persisted) |

Bare `/mode`, `/mode status` and `/mode default` answer with the usage line and change nothing: the mode menu
shows the state, and Settings saves the default. `--mode` is pi's own flag (the output mode), so the launch flag
is `--major`.

Every switch appends a `mode` entry to the session carrying the full post-switch snapshot, which is what makes
the state per session (see **Behaviour**).

## Minor modes

Minor modes are extra instructions toggled independently of the major mode:
zero or more can be active at once, in any major mode. Their blocks
are appended after the delegate block (when in delegate) in registry order
(`align`, then `spec`). Only `align` adds a bridge paragraph to the delegate
block (the planning worker hand-off, said only there and only for change
requests, in the one wording true under both Eagerness choices
(`ALIGN_TRIGGER_SHARED`): any other prompt is answered or delegated as the
delegate block says; when a lighter Investigation worker already found the root
cause and the user then asks for the change, the planning worker's brief carries
it; with Visuals it also
quotes the file schema with `visual` and a drawing paragraph to copy into the
worker's prompt, naming the vis guide's directory, since a worker has no
`vis_guide`); `spec` composes with either major mode and with `align` unchanged, and
carries one paragraph of its own when a spec writer is set (see **Spec
writer**).

- **align** — which prompts open an alignment (a change request) is the chat's
  **Eagerness** (Settings → Alignment, see **Writing style and Visuals**): the
  block carries that choice's trigger paragraph and only it
  (`ALIGN_TRIGGER_PARAGRAPHS`). **Eager**, the default, is master's: any prompt
  that implies work, a short alignment even for a fully specified ask, leaning
  heavily toward asking. **Careful** is one test: what does the user want to be
  different when this is done? The product, however phrased, is a change request;
  wanting to know or understand, with the product left as it is, is a question
  answered in chat; an investigation into something broken or lacking is the
  first step of a change request, its findings on a card; unsure, open the card;
  a clarifying question only when the message can't be planned without one. On
  both, a "go", "yes", "do it" or "fix it" to anything sketched in chat opens a
  card first. On a change request the agent marks the run (`change_request`), investigates (in
  delegate, through a non-editing **Planning & specs** worker — never the
  cheaper Investigation profile, since this is design work; itself otherwise),
  records an alignment with the `align` tool (findings, approach, rejected
  alternatives, and questions with recommendations on architecture, UX, scope
  and trade-offs), then stops and waits for the user's answers; nothing is
  built before it is confirmed. Explicit commands, pointed-at one-liners, a
  user's "skip alignment" and a follow-up that plainly confirms (only an answer
  to an existing card, or the go-ahead for a command to run) are exempt. A reply
  that opens an alignment is a sentence or two naming it; every other reply
  follows the reply shape every main chat gets (**Behaviour**). Text in
  `minor.ts`; see **Alignments**.
- **spec** — every behavior change is spec'd: the agent finds its roots in the
  project's `.sova/spec/` documentation with `map` and `where`, looks at their
  contents with `toc`, runs `impact --near` on what it will change, and `read`s
  each root and each passage it needs, exact, finishing fragments at
  `end == total`; whole-chain `packet` and `scope` remain available for
  deliberate machine inspection and review. A page's success
  or `done` status is not complete context or proof of reading. It writes a claim for behavior no claim
  covers in a feature draft before coding, claims only the files the task
  changed, leaves none of them unclaimed, reads before finishing each § the
  census note's one `Unread § your change landed in` line marks read first
  (its command lists the rest), and records a verification note per promise it
  changed (`evidence --note`), saying what it didn't verify. The branch's landing
  makes its drafts official (`land`, after the checks pass, committing the docs with
  the code); drafts that don't fit come back to the chat to fix, with no commit
  (a clash: `refresh`). Where nothing lands branches, the agent runs `land` once
  before its last commit. A branch isn't done or ready to land until each promise
  it changed has its note, and the go-ahead to build or merge covers committing the
  docs with the code; a draft whose branch already landed without it lands with a
  fresh branch from the default branch, never on the default branch itself.
  `agree` is only for a decision the user made in the chat: it stamps the record
  and makes nothing official; a Land is never agreement.
  Work that changes no behavior — refactors, tests, tooling — is exempt, and
  the agent says it is claiming the exemption. The documentation changes only
  through drafts; a promotion `conflict` is per declaration, and it is
  re-applied in a new draft from current. The discipline itself is two
  files, plus a third for chats, each one copy: [`spec-mode.md`](spec-mode.md), the short
  finding-your-way part that rides every turn, and
  [`../spec/WRITING.md`](../spec/WRITING.md), the writing procedure (drafts,
  agreeing, verification notes, landing, a worker's duties). The third,
  [`../spec/AGREED.md`](../spec/AGREED.md), says how a chat lists what the user
  decided, builds against that list, never builds a workaround and calls it
  met, checks built work it takes over before changing code, fixes simple differences back only after the check has reported and shows the rest before it calls the work done; a chat's spec block ends with one paragraph on it
  (`SPEC_AGREED_PARAGRAPH`, `prompt.ts`), never a worker's, nor in a chat whose
  tools run on another machine. Both are capped (1,500 words for `AGREED.md`,
  180 for the paragraph): raise a cap before dropping a word that carries a rule. `minor.ts` reads
  `spec-mode.md` at load: the injected block is that file byte for byte, minus
  trailing whitespace, and its one `sh` block is the shell prefix `minor.ts`
  exports as `SPEC_CORE_SHELL`. A missing, repeated or multi-line block fails
  the load. The writing procedure never enters the prompt: the short part
  tells the agent to read `$core/../WRITING.md` before its first edit that
  changes behavior, and the session's first `[spec census]` note of any kind,
  an `align` go-ahead, or a main chat's first tool call whose input or result
  text names `.sova/spec/drafts/<name>` (or the drafts folder itself), when
  that draft holds an agreed list (`agreed.md`), or that runs the draft tool on
  the named draft (with its `--root`, resolved under those bases) or the `spec` tool with that `draft`
  argument, hands it over once (`CensusHook.takeProcedure`,
  `touchesListedDraft`) unless the agent read it itself; a plain path match is
  the whole search, so naming a path by accident only hands it over early. A
  relative path is tried under the call's folders (its cwd, `cd`, `git -C`,
  `--root` and an edit's folder) and every active worktree the chat tracks,
  deduplicated and capped, so a takeover chat in the main checkout finds a
  draft in its attached worktree. The
  draft touch is a main chat's alone, does nothing for a draft without an
  agreed list or once `AGREED.md` was read or the procedure handed, and
  nothing with spec off. A
  compaction re-arms it, and a reopened
  session restores it from its history (`procedureToldIn`). A chat's hand-over
  is followed by `AGREED.md` under the same rules, tracked apart; a worker's
  never is. A worker given an agreed list (`../subagents/agreed-handout.ts`) is
  told of later changes to it by `agreed-watch.ts`. A project may
  point its agents at both files without the mode; Sova's `AGENTS.md` does. The tools it runs without asking are the three linked into
  the agent directory (`<agent dir>/extensions/spec/core/`, resolved like pi's
  own agent dir: an exact `~` or a leading `~/` is home), always through that
  `sh` recipe, never a guessed path. A copy inside the
  project is read and asked about first. Replies carry "Also updates §X:
  <what>" (below) and, where the chat keeps an agreed list, that list and how the
  result compares with it; nothing checks either: a turn ends when the model stops, with no re-prompt, warning, record or card about
  its spec changes. A foreign § (one that existed before the task started) that
  the change contradicts or visibly extends is updated in the task's draft
  without asking and listed in the reply ("Also updates §X: <what>").
  A request, hook, helper or CSS class is plumbing and never counts. No widget,
  command or entry of its own, but one mechanical check (`spec-guard.ts`, plain
  node, shared with the Claude Code workers' hooks). Local coverage needs a
  spec, Git, and the trusted tools; unavailable or partial inputs are not
  complete coverage. The check is disabled in a remote session:
  - **Census on a Git delta.** After any tool call, bash included, each work
    tree the call writes in (the cwd, a command's `cd`/`git -C`/`--root`, an
    edit's file) has its `git status` (paths and mtimes) compared with what the
    session saw; its baseline is taken at the run's start or just before the
    first call that touches it. Only what changes while one of the session's
    own calls runs is its own: before each call (when no other is running),
    what changed in a known tree since the last look, HEAD moved by another
    process included, is taken in silently and left out of every note
    (`settleCensus`; such a file the session then changes is its own). A
    failed call (an error result) is closed like any other; one blocked or
    aborted before it ran (no `tool_result`) is closed at `tool_execution_end`
    (`CensusHook.close`), so it never holds the settle off. Each tree's state
    keeps `landed` (the session's own files the census maps, with their §);
    a worker writes it to `SOVA_SPEC_LANDED_FILE` for its parent's one
    landed line (subagents README). When a path is new
    (a commit's files count too), `census --changed --base <session-start
    HEAD> --own-base …` runs (`--spec` the draft this session created, else
    the newest one created since the session started, else in a linked
    worktree its newest) and, on the first in-boundary change,
    each new file in the boundary or mapped outside it, or a new file outside
    it that no claim maps, a short `[spec census]` digest is appended to that
    tool result: a header (`N changed file(s) in the boundary, M unclaimed`,
    plus `; K mapped outside the boundary` when K > 0), a "No draft yet" line
    while there is none (once a session per tree), `New:` with at most 8 files
    and 3 § each, then `(+N more)`, and one line for the new unmapped files
    outside the boundary ("spec any whose change a user sees"). It names no
    foreign §. Both pi and Claude Code workers retain a separate census state
    per tree, including when returning to a tree already seen. A census that
    can't run gives the model one line, `[spec census] incomplete: <why>; run
    census by hand`, once per cause per tree until a census there runs again;
    a census that printed nothing names why (its first stderr error line, else
    a timeout or its exit status); there is no toast. Tools that cannot write the repo
    (`CENSUS_SKIP_TOOLS`, exact names: read, grep, find, ls, align, the agent
    and team listing tools, agent_wait (it waits on workers and writes nothing
    to the repo), the link inbox tools; never bash) skip the census:
    no look, no baseline move; what changed meanwhile is taken in before the next
    writing call. The same digest says, on the call
    that did it, when the current spec (`manifest.json`, `claims/**`) was
    written by hand: an edit or write call on it, or a shell command that
    changed it, judged by the files, never the command's text (`handWritten`:
    not while a merge, rebase, cherry-pick or revert is under way, nor bytes a
    promotion receipt's `after` hashes record, nor bytes equal to HEAD's or the
    default branch's); and when a git operation
    rewrote a commit a draft's evidence names (a rebase, reset or amend: the
    commit was on the branch before the call and isn't after), with the
    way back: `git rebase --abort` while the rebase is under way, else, with
    no uncommitted changes, `git reset --hard <the exact old tip>` (the census
    relay, which has no sha, says to find it in `git reflog`); then merge
    master in instead. Both look at the trees the call works in (`cd`, `git -C`).
    Evidence commits `census --changed` reports as orphaned (`orphanedEvidence`)
    that the guard didn't already name are relayed once. Spec files a merge
    leaves in conflict get one note per conflict: merge-manifest first for the
    manifest, then the one recovery (the default branch's whole spec), plus the
    merge-claims driver setup when a claim file conflicted without it; during
    a rebase it says to abort it rather than run merge-manifest. A
    promote call's `driftWarnings` (a removed quantity another § still states)
    are relayed on its result in the same `[spec census]` note, never a block.
    `PI_SPEC_CENSUS_HOOK=0` turns it off.
  - **In pi workers.** Workers start with `--no-extensions`, so the mode
    extension is absent there; the subagents spawn path loads
    `spec-worker.ts` (`-e`) into every code-writing pi worker and member a
    spec-on session spawns: the same census digest (forbidden writes and drift
    warnings included). Nothing runs at the turn's end, and no worker writes a
    spec ledger.

  - **No assessments.** The assessment companion is retired: no session, pi worker
    or Claude Code worker hook runs one or has an assessment tool. An old native
    hook state keeps its assessment fields unchanged and ignored, while its census
    fields update as usual.

  See `../spec/README.md`.
- **memory** — Sova's endless chat (its engine is Sova's, `server/memory/`):
  the model works from summaries of the whole chat and opens any part with
  `zoom`/`date`. Web-only (`MINOR_SURFACES` in `minor.ts`): the engine takes
  `/mode memory on` only while Sova's server applies a switch for that very
  session, through the `sova:web-minor` hook (`WEB_MINOR_HOOK`,
  `webMinorRefusal`); typed by hand, from `--minor` or a profile it is refused
  or not offered, and workers never get it. Turning
  it off always works. It has no prompt block and no mode note
  (`MINOR_PROMPTLESS`): its guide rides the view message Sova sends.

Like the major mode, the prompt is read per turn, so toggles apply from the
next prompt. The active triple (`mode`, `strict`, `minorModes`) is published
on `pi.events` as `mode:state` (`state.ts` `MODE_STATE_EVENT`) on every change,
and again on `mode:discover`: the subagents extension reads it to brief the
workers a spec-on session spawns. Unknown names hand-edited into `minorModes` are dropped on load.
Toggle them from Sova's mode menu or with `/mode <minor> [on|off]`.

### Alignments

While `align` is on, the agent records every alignment with one tool, `align`
(`align-tool.ts`), which is in its loadout only while align is on. An
alignment is a structured document, `al_N`, one per concern; several can be
open at once. It holds a title, a one-line summary, findings (`fN`), approach
steps (`aN`), rejected alternatives with why (`xN`), technical notes (`tN`,
optional: the detail a plan for a non-coding reader keeps out of its other
fields) and questions (`qN`). It records the writing style in effect at its
latest change (`style`: `default` for Technical, `simplified` or `pm`; absent
on documents written before Technical was recorded), and in a session started with
Visuals on a question, and the document once, can carry a `visual`
(`{kind, source}`, a `vis` drawing; at most 3 per alignment). A
question has a topic, the ask, optional context and options (a label and its
`tradeoff`: one plain line on what happens if the user picks it), a recommendation (choice and why) and, once answered, a decision
(a project-safe statement, never a quote). Its id, time, basis, ask, chosen option and target
(the question's optional `spec` at the time) stay with the answer. `recordedBy` is the agent;
`decide`, `accept` and `accept_all` take optional `by` (the person who chose), `reason` (the
explicit why for the choice) and `reasonBy` (the source of that reason, only if known). Supply
these only when true for every answer in that op. The decision keeps the original `recommendation`
and its project-safe `rationale` even on an override. Neither supplies a reason for the choice.
When known, `recommendedBy` is the model that wrote that recommendation (not the importer),
`recordedByModel` the model that recorded the decision, and `decidedByModel` the model that
chose when explicitly delegated. Only a `responseModel` on the reply making the call counts.
Claude Code supplies one when the CLI names a model; other providers may report only a mismatch
or nothing at all. The selected model is not a substitute. Never copy private details or quotes.
If the tool omits unsafe details, it names the fields, not the values. Nothing is backfilled.
Reopening or dropping keeps the earlier decision
in `decisionHistory`. Its replacement names it in `supersedes` unless the earlier decision predates
ids. Those old decisions keep `user` or `accepted-recommendation` as their basis marker.
A question may also
link to the findings it rests on (`basedOn`: `fN` ids) and the approach steps its
answer shapes (`shapes`: `aN` ids); absent means none, as on every older document. Ids are never
reused, so "q3" means one question for the document's life.
The card of differences spec mode shows at the end of a piece of work (`../spec/AGREED.md`, section 4) carries
`differences: {draft}`, set by `create` or an import's file and never added or taken off later; Sova's Spec tab knows
the card by it. A create or import with that card's title (`DIFFERENCES_TITLE`) and no mark is refused, and so is any
call that leaves a live question of a marked card without a promise's whole § in `spec` (`checkDifferences`). A question
such a call writes also names the recorded difference it asks about (`finding`), one live question each, and every option
says its `outcome`, at least one `accept` and one `change`; so does each `decide`, never against its own option's. A card
from before differences were recorded keeps the questions it has.
Before a change of such a card is saved, `align-tool.ts` puts it into the record of its work (`recordCard`): the engine
asks on the bus (`CARD_RECORD_EVENT`, `events.ts`), Sova's server answers (`server/spec-work/card.ts`). Its refusal
changes nothing. When the record can't be reached, a new card, what a question asks about and who a change was given to
are refused, and the rest is saved with a note; the next call makes up for it. The card keeps the work's id
(`differences.work`), what was agreed (`agreed`) and who has a change (`fix.worker`, `fix.to`) as the record gives them.
Only such a card takes `fix` `{q, step, worker?}`, step `sent`: the change an answer asks for went back to be made, and
who has it (`ag_NN`, `me` or a name). It is refused on an open or dropped question, on an answer from before answers had
ids, on one that accepts what was built, on one the user hasn't released, and with an unsafe worker. It belongs to the
question's current answer: reopening or dropping clears it. A `done` card still takes it. That it was made and what the
new review found are recorded with `spec_review`; what an older card holds of those steps still shows (`AlignFix`).
Once one question on such a card is answered, `status implementing` is taken with others open, and again later (the user
goes ahead with what they answered); `done` still needs them all. With spec on, that call or the last answer brings the
decision records of the answers, each once, and `get` has them again (`differenceRecordsText`, `align-tool.ts`).

One call applies a batch of ops to one document, atomically (one bad op fails
the call, with the reason, and changes nothing). The schema lists the fields once;
each op checks its own: `create` (inline),
`import` (`path`: a JSON file a planning worker wrote at an absolute path
outside the repository, validated strictly; only a regular file up to 256 KB,
and refused in a remote session, whose files live on the target: create inline
there; the file takes `technical` and `differences`, and with Visuals the document's and each
question's `visual`; with Visuals, a create or import that leaves the new
alignment without a visual adds one line to its answer saying so), `add`, `edit` (a finding's,
step's or technical note's `text`), `edit_question` (`spec: ""` clears the promise id; `basedOn` and `shapes`
replace the lists, `[]` removing one; with Visuals, `visual`,
`null` removing it), `edit_rejected`, `edit_doc` (title, summary; with Visuals,
`visual`), `remove` (a removed finding or step leaves every question's links, and
the answer names the questions that lost one), `decide` (an answer other than
the recommendation, on a question whose `shapes` steps the call edited none of,
adds one closing paragraph naming them: rewrite a step it changes, leave one
that fits, never re-ask), `accept`
(`qs`: the recommendation becomes the decision; never over a question already
decided, which must be reopened first), `accept_all`, `reopen`,
`drop_question` and `drop_alignment` (each with a `reason`), `fix` (a card of differences only, above), `status`
(`implementing`, `done`, back to `open`), `exempt` (alone, with a `reason`: a
work request needs no alignment), `change_request` (the change-request mark:
touches no document, takes an optional `note`, alone or before the call's other
ops; answered "Marked as a change request."; only the settle nudge reads it, under Careful) and
`get`. A question's links are checked once the call's ops have run (so a create may
link to its own findings and steps: `f1` is the first listed): an id that names no
finding or step of the document refuses the call. Options and recommendations are
checked then too (`checkOptions`), on the questions the call wrote or whose `options` or
`recommendation` it set: with options, the recommendation's `choice` is one option's label, copied
exactly; at most 4 options, no two labels the same (case and bold aside), none of bold marks alone. So relabelling an option and
changing the recommendation with it go in one call, but before any op that records the question's
answer (`accept`, `accept_all`, `decide`): that op judges a question the call wrote as it stands then. The refusal names every question at fault with
its choice, its lettered options and the ways out; an import's also says to correct those lines in the
file and import it again. The rule is one text, `ALIGN_OPTIONS_RULE`, in the tool, the planning
worker's file description and a feature request chat's `align`; a design brief's questions are held to
it too (`optionFaults`), without the limit of 4. An alignment recorded before the rule stays
as it is, and a question the call doesn't touch is never judged. A stored snapshot reads a stray
link as none rather than refusing the document. A field or op borrowed from
elsewhere gets a did-you-mean (`newText` → `text`, `why` → `reason`, op
`delete` → `remove`, `create` with `fromFile` → `import`, a bare op without
`{ops: [...]}`). The result is a compact echo of what is still open. Sessions
written with the older op names (`create` + `fromFile`, `drop`, `accept`
`"open"`) still fold: the state is read from the results' snapshots, never
from the call's arguments.

Status is derived from the data: `aligning` while a question is open (or
there are none yet), `confirmed` once every question is decided or dropped,
and `implementing`, `done` or `dropped` when the agent moved it there. The
user answers in chat ("q2: yes", "your
recs", or "3a": q3's option a, recorded as that option's label), and the
agent records it with `decide` (`basis: "stated"` for the user's own answer;
missing means `unknown`, `automatic` requires the `rule`, `delegated` only when the user explicitly
left the choice to the agent, without `by`) or `accept` / `accept_all`
(`accepted-recommendation`). It must reopen first to replace any answer. With spec on,
the explicit go-ahead offers the decisions to the agent to record in a draft. A call recording
more answers while implementing offers only the new decisions, not a new go-ahead. Without a spec
they stay in the session; align itself neither validates a promise nor writes to a spec. Options are lettered a, b, c… wherever
they are listed, and a recommendation that names an option by its label reads
"b — <label>" (an older one that names none reads as written).

- **State** — each changing call returns the document's full snapshot in the
  tool result's `details`; the newest snapshot per id on the branch wins
  (`foldAlignments` in `align.ts`, node builtins only, also read by Sova). So
  `/resume`, `/reload`, `/fork`, `/tree`, a rewind and a compaction all land on
  the right state with nothing else written.
- **What the model sees** — the tool's description and guidelines (in pi's
  tools section, so they survive a dropped mode section; they carry the shared
  change-request sentence and never name an Eagerness, so switching it never
  changes the tool set or restarts a Claude Code chat's CLI), the align prompt
  block, and a hidden `align-state` message on each user prompt listing the
  open alignments and their open questions, each with its lettered options. A
  compaction writes one more, right after its summary, that also lists their decided and dropped questions: a run
  no user prompt starts (a worker's report) gets no per-prompt note, and the
  summary may state the alignments loosely. Nothing about alignments goes into
  the system prompt: a prompt change restarts a Claude Code session's CLI.
- **No gate; one nudge** — nothing blocks edits or spawns while a question is
  open. A run that is about to settle with no align call, and, under Careful
  only, that the agent marked as a change request (a `change_request` op, or
  any align call naming an op other than `get`, refused or not; never guessed
  from the prompt's or the reply's words; under Eager any run is judged, by the
  Eagerness in effect when it settles), whose whole final reply (its opening summary and its last paragraph; a
  `### Working notes` heading in it is ordinary text) reads like a plan asking the user to decide (`planSignal`: an old
  `## Alignment: <title>` block; a closing question that asks for a decision or a
  go-ahead, never a merge, push or restart confirmation, and not options offered
  back to a user who asked a question; or questions listed under a label such as
  "Questions for you:"), gets one hidden
  `align-nudge` and one more request; never twice in a run. Only a successful
  align call that changed a document or recorded an exemption counts as recorded:
  a refused call, a bare `get` or the mark alone does not.
- **Older sessions** — before the tool, the agent wrote a markdown block that
  was parsed into `align-doc` custom entries. Those stay read-only history, and
  nothing parses markdown any more.

- **Adversarial review** — behind the boolean launch flag
  `--adversarial-review` (off by default; Sova passes it per hosted session).
  Off, nothing here exists: the tool, its schema and the prompt are exactly as
  without the feature (Sova's `server/modes/engine-review.test.ts` pins them to a fixture). On,
  from `session_start` the tool is re-registered with two more ops — `review
  {phase: plan | diff, state, reason, model?, blockers?}` and `close_blocker
  {phase, id, by: check | evidence | waiver, evidence}` — and the rules for when
  to review in its description and guidelines, and `/review plan|implementation [al_N]`
  asks for one (`diff` still names the implementation phase, the id the op and
  the record use). Each alignment then carries a `review` record (a `plan` and a
  `diff` entry: state, reason, model, blockers), so it folds, resumes and
  rewinds with the document. Starting a phase reserves it before the reviewer
  spawns and never runs twice; `status implementing` waits for a running plan
  review and `status done` for every review and every open blocker. The
  reviewer is the chat's subagent profile's `reviewer` route (routed like the
  spec writer; none = no review), spawned read-only (pi `read, grep, find, ls`;
  claude-code `Read, Grep, Glob`) with the fixed prompt `review-prompt.ts`
  writes, which the start's result carries filled in.

## Behaviour

While in delegate, the engine appends orchestration instructions to the system
prompt on every turn (`before_agent_start`), so toggling takes effect on the
next prompt without `/reload`.

**The reply shape.** Every main chat's mode section ends with
`REPLY_SHAPE_INSTRUCTIONS` (`prompt.ts`, a `# Replies` block), whatever its
modes, Normal with nothing on included: open with a short scannable summary
(the answer, what changed, what needs the user, warnings and what went
unchecked), then the full report sized to the question, nothing folded; an
instruction that sets a reply's own shape (align's sentence or two naming a new
alignment, the Overseer's answer groups) wins. The engine adds it
(`withReplyShape` in `modeBlock`), so `composePrompt` stays the mode blocks
alone; a worker's section (`composeWorkerPrompt`) never has it, nor does the
merge queue's own chats' or the release thread's (Sova launches its own named
chats with `reply-shape-off`). The project overseer runs no modes, so it rides that
chat's own prompt; the baton and the Project Assistant, which talk to
non-technical people, never get it.

How those instructions reach the model depends on the host. On pi >= 0.86 the
handler writes the blocks into `systemPromptOptions.sections.mode`, which pi
diffs against the section the model already has, and switching back to normal
with nothing on leaves the reply shape alone in it, so the other instructions
stop applying (a worker with no mode of its own has no section at all). On older hosts without
sections (pi < 0.86) there are no sections, and the blocks stay a whole-prompt
append as before.

A changed section is a cheap tail patch only on models that take
mid-conversation system messages (`compat.supportsMidConvoSystemMessages`:
Opus on pi's anthropic provider, gpt-5.4+, kimi-k3, …). Everywhere else pi
folds it into a new head, and the claude-code provider restarts its CLI and
re-sends the whole history uncached. So a **minor-mode toggle never changes the
section**: its minor blocks are the **head**'s, the minor modes the first run
after the session's start (or its last compaction) was built with. The switch
reaches the model instead as a hidden `mode-note` custom message
(`display: false`) at the next run, one path for every provider: beside the
user's prompt (`sendMessage(…, {deliverAs: "nextTurn"})` in
`before_agent_start`), or steered in ahead of the first request of a run an
extension's message starts (`agent_start`). Turning a mode on carries its whole
block, the text the head would have had, unless that block is already in
context (in the head, or in an earlier note since the last compaction), when
the note points back to it; turning one off says its instructions no longer
apply. A run already under way keeps its mode to its end.

The head is persisted additively in the `mode` entry: a switch records `head`
only while it differs from that entry's `active.minorModes`, and each note's
`details` (`{v: 1, minorModes, guides}`) records what the model has been told,
so a reopened session rebuilds the head it started with and replays its notes
(`restoreHead` in `state.ts`). A compaction loses the cached prefix anyway: the
next run rebuilds the head from the modes active then, and notes the compaction
kept in its recent tail are dropped from requests (`context`) once it has. A
major-mode switch, a Delegate routing change, align in delegate (whose
bridge paragraph follows the active align), and a change of End review where
spec is in the head (its paragraph there is the one for the setting as it is)
still change the section; End review's change is told in a note as well. Spec-writer
routing changes the section when spec is in its head; when spec was introduced
by a note, a new hidden routing note supersedes the earlier writer instead,
without resending the whole guide. This refresh also runs at a worker-wake turn
boundary. Clearing the writer tells the session to write its own draft and
evidence. Align also changes the tool set (its `align` tool), which breaks the
prefix on every provider and restarts the claude-code CLI regardless.

The prompt is the same whoever started the turn. Through pi 1.1.0 pi ran
`before_agent_start` only for a turn the user's prompt starts; a turn an
extension's message starts (`sendMessage(…, {triggerTurn: true})` — a subagent
settling, a team question) skipped it. From pi 1.2.0 the hook runs for such a
turn too (`messageType: "custom"`), so the engine writes its section and takes
its one-shot note there as on a user's turn. A run that starts with no hook (a
queue's wake, `agent.continue()`) and every rebuild of the prompt between runs
still build it from the session's *base* options, which know nothing of
extension sections. Left alone, that patched the mode section out and back in
at the next user prompt, and the claude-code provider restarted its CLI (and
re-sent the whole history) at every switch. So the engine also keeps the
block in the base options: they are reachable only through a command context
(`ctx.getSystemPromptOptions`), which `/mode` and `/align` adopt (the quiet
`/mode sync` adopts it without switching anything; Sova runs it at every chat open) — and from then on every switch, every
`before_agent_start` and every run start (`agent_start`, after pi may have
rebuilt the base on a tool change) writes the current block there.

### Two scopes

The **active** state — major mode, `strict`, minor modes — belongs to **one
session**. Switching in one pi window, or in one Sova chat, changes nothing
anywhere else. It is persisted by snapshotting the whole triple into the same
`mode` custom entry every switch already appended:

```json
{"customType":"mode","data":{"minor":"align","on":true,
  "active":{"version":1,"mode":"delegate","strict":false,"minorModes":["align"]}}}
```

So it travels with the transcript: it restores on `/resume`, `/reload`,
`/fork`, `/tree` and a Sova reopen, exactly like the alignments. The
newest entry with a readable `active` wins; entries written before this
existed, and any future schema this build cannot read, are skipped (they still
render as markers). Restoring writes nothing, so merely opening a session
never appends to it.

`~/.pi/agent/mode.json` holds the shortcuts and the **default a new session
starts from**:

```json
{ "version": 1, "mode": "delegate", "strict": false, "minorModes": ["align"] }
```

A session that has never switched anything follows that default, re-read on
every start — so editing the file (Settings saves it) moves every untouched
session at once. The first switch in a session pins it, and it stops following.
Launch flags (`--major`, `--minor`) apply on top of the default at startup only,
and lose to a session's own snapshot.

Saving the default in Sova is what writes `mode.json`; `/mode <x>`, `/mode strict on|off`
and `/align on|off` never do. A save writes only the fields it names (`saveModeFields`) and keeps the
others as the file has them, so a field nobody chose is not in it. `clearSavedFields` takes a field out
again. A field the file doesn't hold is normal, off, or no minor modes, except for a new user (below); the older `shortcut`,
`minorShortcuts` and `viewerShortcut` fields (the terminal's keys) are kept and unused.

**A new user's starting modes.** `mode-first.json`, beside `mode.json`, says whether this computer's user was
new to Sova at its first start here, and if so the modes they start in:

```json
{ "version": 1, "newUser": true, "mode": "delegate", "minorModes": ["align", "vis"] }
```

Someone who used Sova before gets `{ "version": 1, "newUser": false }`, which changes nothing. Its modes fill
only the fields `mode.json` doesn't hold, so changing the main mode alone keeps align and vis on.
`loadState(path)` is the one function that puts the two files together, for Sova's server and the engine
alike; `loadSavedState(path)` reads `mode.json` alone. Sova's server writes the file once
(`server/first-start.ts`). It is never synced and never written into `mode.json`.

## Create

Sova's third major mode, chosen per chat in Sova's mode menu or with `/mode create` typed in a Sova chat. It does everything delegate does, with
delegate's prompt, routing, teams and strict, and adds what it knows about configuring and extending
Sova. Its own block follows delegate's and changes nothing in it.

- The guide is `create/`: `overview.md` is the mode's block, `shared.md` the rules every lookup returns,
  and one file per topic, whose first line is that topic's line in the table of contents. `guide.ts`
  reads them once at load, and `create-guide-tool.ts` is the `create_guide` lookup. The guide works from
  any folder: it needs no project and no checkout.
- The `playbooks` topic is a contents page: its sections are `create/playbooks/<section>.md`, each opening
  with its own contents line, opened with `create_guide {topic: "playbooks", section}`. A running playbook's
  main chat gets the same contents (`playbookSections()` in `guide.ts`, read by Sova's server).
- `create_guide` is in the loadout only while the chat is in create. Workers get neither it nor the
  table of contents.
- Switching to create turns `align` on and moves no other minor mode.
- No default holds it: `mode.json`, profiles and automations can't name it. Saving the default in a
  create chat saves its last normal or delegate choice.
- Only Sova permits the switch (the `sova:web-mode` hook, `WEB_MODE_HOOK`); a process without the hook
  refuses `/mode create`, and opens a chat saved in create as delegate, leaving its entry as it is.

## Delegate routing

`~/.pi/agent/mode-delegate.json` holds the four profiles. It is **its own
file** on purpose — `mode.json` is rebuilt from known fields on every write, so
a routing kept there would vanish on the next save of the default:

```json
{ "version": 1, "profiles": {
    "planning":      { "primary":  { "backend": "claude-code", "model": "claude-fable-5-2", "effort": "medium" },
                       "fallback": { "backend": "claude-code", "model": "opus[1m]", "effort": "high" } },
    "investigation": { "primary":  { "backend": "claude-code", "model": "opus[1m]", "effort": "low" }, "fallback": null },
    "routine":       { "primary":  { "backend": "pi", "model": "zai/glm-5.3", "effort": "high" }, "fallback": null },
    "complex":       { "primary":  { "backend": "claude-code", "model": "opus[1m]", "effort": "medium" }, "fallback": null } } }
```

- `backend` is `pi` or `claude-code`. A pi `model` is `provider/modelId` and its
  `effort` a pi thinking level (`off`…`max`); a Claude `model` is the CLI's own
  id or alias and its `effort` one of `low medium high xhigh max`.
- `fallback: null` means none. A missing file reads as the defaults; a slot that
  doesn't parse takes its default; an unknown `version` reads as all defaults.
- Edit it by hand. Sova no longer writes it: Delegate routing is edited per
  profile in Settings → Profiles (its Models part), and this file only seeds that
  library and is its fallback. Nothing in this extension writes it.

**Global, read at every turn boundary, never snapshotted.** The file is shared
by every session. A session in delegate re-reads it (one
`stat`) in `before_agent_start`, so an edit reaches sessions already in delegate
from their next prompt. Normal mode never reads it. No session keeps a copy:
transcripts carry the mode, never the routing.

**Which worker a profile uses** (`routing.ts`), decided per turn:

1. The **primary**, if it may run.
2. Else the configured **fallback**, if it may run — **disclosed**: the status
   bar shows `fallback:<profile>`, a warning notification names the reason, and
   the prompt tells the orchestrator to say so the first time it uses it. While
   the primary is in use, the prompt offers the fallback for a retry only if it
   can run too; a fallback known not to run is named with its reason, and a
   failed primary then means asking.
3. Else **nobody**: the prompt tells the orchestrator to ask the user which
   model to use before delegating that kind of work. It never picks a model of
   its own — not even one that is offered.

"May run" is decided from **discovery** and the **model policy**:

- Discovery runs on entering delegate, on every session start or `/tree` while
  in delegate, and at a turn when the routing changed or a backend's last answer
  has aged out — a model list after 10 minutes, a failed discovery after 1
  minute, a backend that wasn't loaded at the very next turn — in the
  background, never blocking a turn. A turn while a probe for the same routing
  is still running joins it rather than restarting it, so a notice the probe
  owes (entering delegate announces fallbacks) is never dropped. pi models come from
  the session's model registry (with each model's supported thinking levels);
  Claude models from Sova's Claude catalog (`claudeOffer()` in
  `claude-code/catalog.ts`, the list `agent_models` gives, with each model's
  efforts), since the `claude-code` backend is built into the subagents
  extension and never registers: no `claude` process, never "not loaded". No
  worker starts at load or in normal mode.
- A backend that answers and doesn't list the model, or lists it without that
  effort, makes the tuple unavailable (efforts are never clamped silently). A
  model's efforts are what the backend reported, cut to what the backend accepts
  at all (`effectiveEfforts` in `delegate.ts`, the rule Sova's settings use
  too); nothing usable reported — no list, `[]`, or only efforts the backend
  would refuse — means unconstrained. A
  backend that isn't loaded at all counts as unavailable too — `agent_spawn`
  would refuse it (claude-code never is: it is built in).
- **Except a Claude model the catalog doesn't know.** A model can ship before
  the catalog lists it, so a shape-valid Claude id (no `/`, no leading `-`, no
  whitespace) missing from the catalog is "not verified" and stays in use,
  exactly like a failed discovery; only a shape-invalid id is refused. pi's
  registry is local and reliable, so a pi model it doesn't list stays
  unavailable.
- **A failed discovery is not absence.** A registry that throws, a backend that
  timed out: the tuple stays in use, "not verified", and spawn has the final word. If a
  spawn then fails on model availability, the prompt says to retry once with
  that profile's fallback and say so, and otherwise ask.
- The **policy** is re-read per turn: a model or provider it keeps from
  subagents makes that tuple unavailable, so the profile moves to its fallback
  — disclosed, with the policy's reason — or asks. Spawn still enforces the
  policy on its own; nothing here routes around a denied provider to a model
  nobody configured.

## Vis catalogue and guided tours

The vis catalogue (`vis/overview.md`) teaches drawing kinds and a separate tool-backed `tour` entry.
`vis_guide {kind:"tour"}` returns `vis/tour.md` alone: a short core with the rules behind most failed
dry runs first, a sign-in checklist, the dry-run, recording, waiting and visual-checking workflow, a
failure-to-fix table and one worked example. The rare cases are parts `vis_guide` returns by name, each
alone (`VIS_TOOL_PARTS` in `minor.ts`; never listed as kinds): `tour-signin` (sign-in and test accounts),
`tour-sites` (sources, site approval, sandbox, network rules), `tour-sova` (recording Sova itself) and
`tour-sharing` (links, hand-offs, published editions). Each rule lives in one file. It is not a fence grammar;
there is no executable `vis tour` fence and merely reading a message never records a browser.

The catalogue's second tool-backed entry is the Lookbook: `vis_guide {kind:"lookbook"}` returns
`vis/lookbook.md` alone (when the user has asked for one, how to start, read and pass on), and its parts
`lookbook-setup`, `lookbook-directions` and `lookbook-passing-on` each alone. Sova serves the `lookbook`
tool itself, only while vis is on. `design-guide.ts` (node builtins
only) reads `vis/lookbook-directions.md` for the 20 styles (one `- Name: definition` line each, or the
module refuses to load) and `design/` for a design session's system prompt (`session/`) and the
coordinator's (`coordinator.md`). A session's task part is `session/task-screenshot.md` only when a Rebuild
screenshot or a found screen is among its pictures, `task-description.md` when that screen reaches a model that reads
no pictures as words, `task-pictures.md` when it gets pictures none of which is a screen to rebuild (page images,
a screenshot for its feel), else `task-create.md`; `brief.md`'s PICTURES part says how the message numbers and names
them. Nothing autoloads for these sessions (no skills, no context files). A run's design skills are only those the user
names with `lookbook`'s `skills`, listed in each run's messages by Sova: the Creative Director reads them with pi's `read`,
its one built-in, and a design session only through the served `design_skill` reader, at any point while it writes
(SKILL.md first, then the files for the part it has reached). A session's prompt (`session/delivery-tool.md`) leaves
it the choice to write its page in one `design_stream` call or to build it in steps (start, append, edit, read back);
Sova checks the page at `design_hand_in`. A reply-route model (`session/delivery-reply.md`) still writes each page
whole between the markers, and may change one with `design_stream` edits.

A host may add a session's own drawing kinds through the `sova:vis-own-kinds` hook (`VIS_OWN_KINDS_HOOK`
in `minor.ts`, a `globalThis` function `(sessionId) => [{kind, guide, line}]`; Sova's server installs it
from the session's card snapshot). At `session_start`, when it gives any, `vis_guide` is registered again
with those kinds in its `kind` list and one line each in its description, and returns each one's guide
for it. Only namespaced words (`<owner>.<name>`, with a dot) count, so it never replaces a kind of the
catalogue; with the hook unset (a worker) the tool is exactly the catalogue's.
Drawing entries still return `vis/shared.md` followed by their own file, unchanged.

Sova supplies `record_tour` and `show_tour` through its hosted tools (also on its Claude Code
provider), only while the vis minor mode is on. Align with Visuals alone retains drawing guide/check
access and grants neither tour tool. This portable extension registers no recorder
and depends on no Sova runtime; without those hosted tools the guide says the workflow is
unavailable, not to substitute shell screenshots. Organization hand-off sessions get only a
scoped `show_tour` for reviewed tours already attached to their conversation.

## Writing style and Visuals

`~/.pi/agent/mode-align.json` (`align-settings.ts`, node builtins only) holds
the align mode's Eagerness, writing style and Visuals; Sova's Settings → Alignment writes it:

```json
{ "version": 1, "style": "pm", "visuals": true, "eagerness": "careful" }
```

- `eagerness` is `careful` or absent (**Eager**, the default; `eager` written by
  hand reads the same, anything else is malformed). The writer stores it only for
  Careful, so an Eager file is byte for byte what an older device accepts (an
  older device's strict parser refuses a Careful one). Only the block's trigger
  paragraph and the settle nudge depend on it; it is re-read at every turn
  boundary, and a later change reaches an open chat as one hidden `mode-note`
  at its next run (`buildAlignEagernessNote`: the new trigger paragraph,
  replacing the block's), possibly beside a style note; its details record the
  Eagerness told and the head's, and a head built Careful is in its `mode-head`
  record (`restoreHead`; none recorded: Eager).

- `style` is `pm` (Project manager, the default: the fields the user reads
  describe only screens, controls, wording, states and flows, no code; technical
  choices with a user-visible effect are asked as product questions; the
  technical detail goes in technical notes), `simplified` (short sentences in
  everyday words, about 5 findings and 6 steps, files only when the user must
  recognise them, each question's context saying what changes for the user) or
  `default`, shown as **Technical** (no added text: files, code and technical
  trade-offs in the plan). A saved `default` stays `default`, never migrated. Its paragraph
  (`ALIGN_STYLE_PARAGRAPHS` in `minor.ts`) follows the align block when the head
  is built; a later change reaches an open chat as one hidden `mode-note` at its
  next run (`buildAlignStyleNote`), once per change, its details recording the
  style told and the head's (`restoreHead`), so a reopen neither repeats it nor
  rebuilds the head with the new style. The style is re-read at every turn
  boundary.
- `visuals` is read once, at session start: the `align-visuals` flag (`on` |
  `off`, which Sova passes from each chat's launch record) wins; without it the
  file is read. With align on it adds `ALIGN_VISUALS_PARAGRAPH` after the block
  (and the style's), the `visual` fields to the align tool's schema (the import
  file's too), in Delegate the drawing half of the bridge
  (`buildDelegateAlignBridge(true)`, `PLANNER_VISUALS_PARAGRAPH`), and the vis
  tools to the loadout even with vis off (`visToolsWanted`, the one rule Sova's
  `vis_check` follows too).
- A subagent profile's optional `alignment` (`{eagerness?, style?, visuals?}`) overrides the
  file field by field for chats on it (`resolveAlign`).
- Missing or malformed reads as Project manager with Visuals off and Eager; a head that
  nothing records was still built in Technical (`restoreHead`), so an older
  chat rebuilds its head byte for byte and gets Project manager as one note; the strict parse
  (`parseAlignSettings`) refuses an unknown key or value, and the mesh checks
  with it before writing.

## Spec writer

`~/.pi/agent/mode-spec.json` (`spec.ts`) names the worker that writes the spec
while the `spec` minor mode is on — in **either** major mode, since spec is
independent of Delegate:

```json
{ "version": 1, "writer": {
    "primary":  { "backend": "claude-code", "model": "opus[1m]", "effort": "medium" },
    "fallback": null } }
```

- `writer: null` (the default, and what a missing or unreadable file reads as)
  means none: the session writes draft claims and evidence itself, as before.
  A primary that doesn't parse reads as no writer (there is no default worker
  to fall back to); a fallback that doesn't parse, or repeats the primary,
  reads as none.
- Tuples are exactly Delegate's (`WorkerChoice`, `parseChoice`), and the file
  is its own for the same reason `mode-delegate.json` is. Edit it by hand;
  Sova no longer writes it (the spec writer is edited per subagent profile in
  Settings → Profiles (its Models part); this file only seeds that library and is its
  fallback). Nothing in this extension writes it.
- **Global, read at every turn boundary, never snapshotted.** A session with
  spec on re-reads it (one `stat`) in `before_agent_start`; with spec off it is
  never read.
- **Routed and probed like a Delegate profile** (`routeWriter` in
  `routing.ts`): primary, else the disclosed fallback, else nobody — ask. Its
  backends are discovered whenever spec is on, outside delegate too, with the
  same TTLs; a writer off its primary shows in the footer and is announced.
- **The prompt.** When spec is on and a writer is set, one paragraph follows
  the spec block (`buildSpecWriterPrompt` in `prompt.ts`; `spec-mode.md` stays
  byte-identical): spawn that one worker with `agent_spawn` on exactly that
  backend, model and effort to write draft claims and record evidence; give it
  the relevant spec passages quoted literally, the files the task changed and
  the verification done. Pass new decisions from ordinary discussion, align or
  delegation with their project-safe reasons and known sources. The writer
  records the recommendation and its rationale separately from what was chosen
  and why; it writes only under `.sova/spec/drafts/`, never
  `claims/` or `manifest.json`; the session checks its draft, runs the checks
  and the census, and records a note per promise; the landing makes it official. An
  unavailable model means one retry on the listed fallback, disclosed, else
  asking the user — never a substitute. A writer that can't run at all is
  rendered as Delegate renders a profile with no worker. The paragraph is the
  session's alone: a worker is never offered a writer (see **Workers**).

## End review

`~/.pi/agent/end-review.json` (`end-review.ts`) is the normal per-computer **End review** switch, on
by default (Settings → General → Spec). It stores `{ "version": 1, "on": boolean }`; a missing,
old, unreadable or unknown-version file reads as on, and only a stored `false` turns it off. It covers
only the end check and its differences card: on, the prompt paragraph, agreed-list hand-over and done
mark ask for a review of every changed promise, agreed line and the journey, and the card (the mark never waits for the card's answers); off, no review is required,
the paragraph (`SPEC_AGREED_PARAGRAPH_OFF`) and hand-over tell the chat not to run the end check or
show a differences card and to compare affected promises through `spec_review`. The agreed list, first
wording, worker hand-out and worker reports still run, and the off paragraph keeps its agreed-list
steps including "A small change is one line" (only the end-check line is left out). A change is read
afresh at the next hand-over, prompt and done mark, without a restart. A running chat with spec on is
told of it once, at its next turn, in a hidden `mode-note` carrying the paragraph that applies now
(`buildEndReviewNote`; the note's `details.endReview` keeps the value told, so a reopened chat hears only
what it missed). A turn under way keeps the value it began with.

## Project minor modes

A project can ship minor modes of its own: `<checkout>/.sova/minor-modes/<id>/MODE.md`, where the
checkout is the nearest folder at or above the session's cwd holding `.git` (else the cwd; a
relative cwd has none). The user docs are `site/src/content/docs/modes/project-modes.md`; the
product claim is §chat.mode-menu/project-modes.

- **Format** (`project-format.ts`, no imports): the id is the folder name,
  `^[a-z][a-z0-9-]*$`, at most 30 characters, never a built-in's. `MODE.md` is a strict `---`
  frontmatter with only `description` (required), `workers: yes|no` (default no), `tools`,
  `commands` and `hooks` (each a JSON array; lines starting with whitespace continue a value), then
  a non-empty body. A tool is
  `{name, description, params?, command, timeoutS?}`: at most 16, `name` lowercase with single
  underscores (at most 32), `params` a JSON schema of `type: "object"`, `command` an argv whose
  first element a bare program name on `PATH` (the machine's own, not covered by approval) or a
  `./` path; every element containing `/` must be a `./` file inside the mode folder (passed as its
  absolute path; `scripts/x.js`, absolute paths and `../` are parse errors), `timeoutS` 1–600 (default 60). The model sees a tool as
  `projectToolName(id, name)`: the id with `-` as `_`, `__`, the name. There is no key that turns
  a mode on: a mode is on only when the user (`/mode`, Sova's menu) or the Overseer turns it on.
- **Commands and hooks** (`commands`, `hooks`; parsed here, run by Sova, never by this extension).
  A command is `{name, description, params?, run, timeoutS?}` (at most 16; the tool-name rule; `run`
  under a tool's `command` rules; parsed into a tool's shape with `run` as `command`). A hook is
  `{on, run, timeoutS?}` (at most 8; `on` is `turn.started` or `turn.ended`; default 30 s). The
  snapshot carries `commands` / `hooks` only when declared, and `snapshotShaInput` adds them only
  then, so every copy made before them keeps its sha. `toolsHash` covers them too: with either key the
  first hash line is canonical JSON of `{tools, commands, hooks}`, without both it is the tools array
  as before (so no earlier approval is asked again), and it is `""` only when all three are empty.
  `refuseCall` re-hashes with them. Sova runs them in the chat's own process (its
  `server/mode-commands.ts`). Hooks need the user's own approval:
  `isApprovedByUser` (project-tools-approval.ts), and `recordApproval` keeps a `user` record `user` when
  the Overseer records the same hash.
- **Discovery** (`project-discovery.ts`, node builtins only): `discoverProjectModes(cwd)` lists
  every usable mode and every broken folder (`bad-id`, `clash`, `no-entry`, `parse`) and never
  throws; one bad folder never hides the others. The server imports it for the menu.
- **Namespace.** Project modes never enter `minorModes`. The `mode` entry and the mode-note
  details carry `projectModes: [{id, sha}]` (turn-on order; older readers ignore it). At turn-on
  the engine writes a `mode-project-snapshot` custom entry with the block text, description,
  `workers`, the tools and `toolsHash`; its `sha` (`snapshotShaInput`) is the copy's identity, so the
  server's "changed" is one compare of the listing's sha with the on ref's (reference files are not
  in it: the agent reads them live); while a mode is on, it is rebuilt from that entry on the branch, never re-read from
  disk, so the head rebuilds byte for byte on reopen and an edit reaches the session only by
  turning the mode off and on. A deleted or broken folder leaves an active mode on from its copy.
- **Prompt.** The block is `projectModeBlock(id, dir, body)`: `# Project minor mode: <id>`, a
  `Folder:` line, one line on relative paths, then the body. It follows the built-in minor
  blocks in the head, and reaches a running session in a hidden mode note, like theirs.
- **Tools** (`project-tools.ts`): registered while the mode is on, unregistered when it goes off.
  A call spawns the command in the session's cwd, writes the arguments as JSON to stdin, with
  `SOVA_MODE_ID`, `SOVA_MODE_DIR`, `SOVA_PROJECT_ROOT` and `SOVA_TOOL_NAME` set, kills the process
  group past the time limit, and returns the exit code, stdout and stderr, each cut at 256 KB.
  Before each call it compares the snapshot's `toolsHash` with the files on disk and refuses on a
  mismatch, asking for re-approval.
  It also refuses, running nothing, a `./` file that is a symlink out of the mode folder, and
  every call while the session's sandbox is On (the sandbox confines only the session's own tools).
  Approvals (`server/project-mode-approvals.ts`) keep the last 8 approved `toolsHash`es per
  checkout realpath and mode.
- **Approval.** At `/mode <id> on` the engine reads the same approval store Sova's menu
  writes: a mode with tools turns on only when that exact `toolsHash` is approved for its
  checkout, otherwise it is refused ("Minor mode <id> not turned on: <id> runs the project's own
  tools: approve it from a Sova chat's mode menu first"); it never asks. A worker
  never turns a project mode on itself: it gets them from the session that started it. `toolsHash` covers the declared tools and every file in the mode folder,
  recursively, dotfiles included, except the top-level `MODE.md` (`./path sha` lines, sorted; a
  symlink hashes as its target path), so a sourced helper or an imported sibling can't change
  under an approval; editing the body never asks again. A mode with tools past 1000 files or 50 MB
  is broken. Discovery and the call-time check both hash through `toolsHashOf`.
- **Workers.** A mode with `workers: yes` is in the worker prompt after spec's block, from the
  parent's snapshot, with its tools when the worker has `bash` (a read-only or remote worker gets the
  block only; a worker on its worktree's own config gets neither; the tools refuse in a worker as in the parent); a worker carries at most 8 modes, built-in and project.

## Workers

A worker is not a chat, and it gets only what its parent's modes mean for it
(`MINOR_WORKER` in `minor.ts`, a record over every minor mode, so a new one
cannot compile without deciding):

- **Major modes never reach a worker**: workers spawn no workers, so Delegate
  has nothing to route there.
- **`spec` does; `align` and `vis` do not** (a worker's replies are read by its
  parent session, not rendered for the user). `composeWorkerPrompt` (`prompt.ts`) is the
  worker-scope minors only: for spec, the `spec-mode.md` block byte for byte,
  then `SPEC_WORKER_NOTE` (its parent's branch's landing makes the drafts
  official; the brief is the go-ahead; it works in the draft the brief names, or
  says which it started, and records its notes there; it commits only when the
  brief says so, and then only on its branch, never by landing on the default
  branch; the final report lists each foreign § it updated; it never says
  promote; the same words as
  the writing procedure's Workers section, which its census hands it, that
  section first, with its first note).
  Never the Delegate block, the align block or bridge, the vis guide, or the
  writer paragraph.
- **Delivered over the bus** (`events.ts`), like the sandbox's state: the
  extension emits `mode:worker` `{version: 1, minorModes, prompt?, projectModes?, card?, coordinatorCard?, plan?}` whenever the
  session's state is resolved or switched, at `/mode sync`, and on
  `mode:worker-discover` (which may carry `named: ["al_N"]` plan ids from the objective or prompt). It follows the active modes, not the prompt head: a
  minor toggle that reaches the chat only as a hidden note reaches the next
  worker whole. The
  subagents extension appends `prompt` last to each worker's system prompt at
  spawn (pi and Claude Code alike), and takes it afresh at a resume. A switch
  never reaches a running worker.
- **The plan the chat agreed** (`align.ts` `workerCardText`,
  `coordinatorCardText`, `workerCardPlan`): standard, always on (no switch and
  no file), the event carries `card` (the shortened slice for a chat's own
  worker: title, summary, each decided question's topic and decision, open
  ones marked open, steps, technical notes, findings and "Turned down: do not
  build these"; never an option, drawing, recommendation's why, review or
  dropped question), `coordinatorCard` (the whole card for a team's coordinator,
  a sibling of `toMarkdown` with T6's opening, every field labelled, decisions
  first, taken letter only when recorded, earlier answers and dropped
  questions void, review blockers, no id counters) and `plan` (`{id, title}`).
  Among implementing alignments the last touched leads, at most 3 are in full
  and the rest named; a non-implementing plan named by id (`al_N`) in the
  objective or prompt rides on `mode:worker-discover` `named` and is attached
  as reference only under its own heading and opening (never a dropped plan).
  The subagents extension appends the right one after `prompt`, hands a
  coordinated team's member one line naming its coordinator instead
  (`workerCardHeldText`; when only a named reference plan is handed over,
  `workerCardReferenceHeldText`), and records `plan` with the worker so its row can
  name what it started from. The card is not a mode: `minorModes` and the modes
  chip are untouched. A chat that is implementing an alignment also has one
  paragraph of its own text say so (`WORKER_CARD_PARAGRAPH`, or the
  Delegate+align bridge's clause in its place), every main chat has T1's
  team-start paragraph (`TEAM_START_INSTRUCTIONS`, inside Delegate's block or
  once in a normal chat's section), and T5's paragraph names the whole card
  for a coordinator and the shortened card for a standalone worker. A worker
  already running keeps what it started with; the old Experimental
  `align-worker-card.json` is ignored and left on disk.
- **The worker role.** A worker on its worktree's own agent dir loads that
  tree's copy of this extension. The worker marker (`subagents/worker-mark.ts`,
  loaded first) answers `subagents:worker-discover`, which this extension asks
  at load; answered, it ignores `mode` snapshots on the branch (a `fork` copies
  the parent's) and `mode.json`, runs normal with the worker-scope minors of
  `--minor`, never strict, offers no writer and injects `composeWorkerPrompt`
  (its prompt head is its own; a mode note, if any, carries the worker form).
  An older extension never asks, and nothing is passed as a flag it would
  reject.

## Limits

Delegation bias and profile choice are instruction-level: the orchestrator
decides which profile a task is, and a user can always name a worker outright.
Even in strict mode the orchestrator
keeps `bash`, so nothing hard-forces delegation; strict only makes `edit` and
`write` unavailable. Mid-turn toggles apply from the next prompt. Alignments
are agent-driven: the user's answers reach a document only through the agent's `align` calls.

## Verification

```sh
cd extensions/mode
node --test modes.test.ts     # pure state/prompt/minor/routing/events logic
node --test delegate.test.ts  # the routing file: defaults, parsing, persistence, per-turn re-read
node --test routing.test.ts   # primary → fallback → ask, discovery failure, policy
node --test spec.test.ts      # the spec writer file: parsing, persistence, per-turn re-read
node --test align-settings.test.ts # mode-align.json: strict parse, tolerant read, profile override, the paragraphs, the trigger per Eagerness, the style and eagerness notes, visToolsWanted
node --test align.test.ts     # alignments: ops, strict input and import, hints, fold, echo, note, nudge heuristic, legacy entries, the slice a chat hands its workers
node --test review.test.ts    # adversarial review: the review and close_blocker ops, slots, guards, the record's normalization, the reviewer prompt
node --test spec-guard.test.ts # the census: digest, per tree (real Git + spec tools), failure once per cause, write guard, drift note, command detection
node tests/spec-worker.mjs    # real pi session loading only spec-worker.ts (a pi worker's -e): the census digest; no turn-end check, no ledger
```

These files and their tests import no Sova runtime, so they run on a standalone copy of `pi-config/`.
How the engine runs them (its hooks, commands, re-reads per turn, the prompt it builds) is tested in
Sova's `server/modes/` (`engine-hooks`, `engine-rules`, `engine-review`, `engine-project-tools`, and the golden
recordings).
