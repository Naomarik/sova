# §tools/spec — The spec tooling's notes to the agent
> Part of the Sova design spec · [overview](../design/overview.md)

The spec tools preserve declared requirements, keep proposed changes separate, and report what
was checked against particular inputs. Their checks establish structure and applicability, not
semantic correctness. The minor mode adds task reminders and the census note, hands the writing
procedure over once per chat when the agent starts to change behavior, names once after a
session's last edit the foreign § its change landed in that it hasn't read, names in a finished
code-writing worker's summary the § its changes landed in, and never holds a turn's end; response wording is not proof that implementation and requirements agree.

Complete graph queries remain available to machine consumers. Bounded packets deliver exact
requirements within an explicit whole-response budget, with continuation and unknowns kept visible.
Beside the full-closure packet, a contents view (`toc`) lists a claim's one-hop neighbours with what
each is and why it is linked, and single-passage reads (`read`) return one claim without its chain,
so the agent chooses what it reads.
A map (`map`) shows every area on one page, and `where` finds the claims for a source file or a name,
and ranks claims by the words of a topic.
Draft commands say what a draft introduced apart from what the spec already had, and a spec conflict
a Git merge leaves has one recovery, given in the same words by the docs and the refusals.
A report names the drafts left behind, and a prune deletes only the drafts on a list the user approved,
or the drafts the tool confirms are already official. One command makes every draft of a branch, or
only the branch's own it names, official at its landing, all or nothing, with each promise's
verification note from its chat. Drafts made in a repository's main checkout on its default branch
stay uncommitted there (§tools.spec/main-checkout-drafts).
Records may also declare `embeds` (surfaces drawn inside a claim), `core` and `about` (the target a
note serves), `notOwned` (on an area, the claims elsewhere that own what a reader might look for in it), and an `agreed` decision (who decided, when, and where the go-ahead was given); the claims flagged `core` form an
always-on frame that arrives with the first page of a `read`.
A claim over the size cap is warned about when a draft takes it there or grows it, and never refused.
They change context delivery, not release policy.
In Sova, every chat and worker, the merge queue and releases run the spec tools of the copy of Sova
that runs them, never another copy a link in the pi folder leads to (§tools.spec/mode-reading); the
pi terminal and a remote target use their agent dir's.

## §tools.spec/census-note — The `[spec census]` note stays short

After a tool call that brings new changed files, and only then, the `[spec census]` note says what
the census found (the one exception is the unread line, §tools.spec/unread-landed), the same in pi sessions, pi workers and Claude Code workers. Only what changes
while one of the session's own tool calls runs is the session's: a file changed, or a commit made,
between its calls (another process sharing the work tree, a worker, the user's editor) is taken in
silently before the next call and left out of every count and line, so a session that changes
nothing itself never gets a note or `No draft yet`. Such a file the session then changes itself is
its own from that call on. A call that fails (a shell command that exits non-zero) is closed exactly like one that
succeeds: what changed while it ran is its own and gets the same note, and no later change between
calls counts as the session's because of it. A call that never ran is closed without a census
where the host says so (a call blocked or aborted before it started); any other call left open
stops counting as running when the next prompt starts a run. A worker's changes reach the worker's own census note, never
its parent's; when the worker settles, its parent gets one line naming where they landed
(§tools.spec/worker-landed).

- a header, "N changed file(s) in the boundary, M unclaimed", followed by "; K mapped outside the
  boundary" when K is above 0; it gives no foreign count;
- `No draft yet`, printed once in a session per work tree, on the first note that has it;
- `New: <file> → §a, §b, §c (+N more)` for the new files: at most 3 § per file and at most 8 files;
  a file no claim maps still reads `unclaimed`;
- one line for the new files outside the boundary that no claim maps: "Outside the boundary, no
  claim maps: a, b (+N more): spec any whose change a user sees";
- the write guard, orphaned-evidence, spec-conflict and promote drift notes, when they apply;
- on the session's first note of any kind, once per chat, the writing procedure after the digest
  (§tools.spec/writing-on-demand);
- at the first call after the session's last edit, the one `Unread § your change landed in` line
  (§tools.spec/unread-landed).

The spec-conflict note comes first, once per conflict, when Git holds spec files unmerged. A
conflicted `manifest.json` gets the `merge-manifest --write` command to run first and, if it
refuses, §tools.spec/conflict-recovery's recovery; claim files in conflict with the manifest merged
get that recovery alone (from "take"). Both name the project's default branch where the recovery says
`master`. With records beside each claim file, a conflicted record file is treated like the
manifest, and the recovery is per area (§tools.spec/conflict-recovery). Each time HEAD moves (and at
the first look), the note asks the core whether the spec now holds records both ways, and if so says
once, with the core's own words, the one command that finishes it (§tools.spec/record-layout). When a claim file conflicts and the `merge-claims` driver (§tools.spec/git-merge) isn't
set up for it in that clone, the note ends with the one-time setup. During a rebase it says to abort
the rebase instead.

It has no `Foreign §:` line, no `Rule:` line and no `New claims under a foreign §` pairs, and a newly
touched foreign § alone never fires it (the unread line alone lists foreign § to read). Returning to a work tree retains its census state. When the
census can't run, the model gets one line, "[spec census] incomplete: <why>; run census by hand",
once per cause per work tree until a census there succeeds again; there is no toast. When the
census printed nothing, <why> carries the first error line it wrote to stderr (else its first
stderr line), else that it timed out or its exit status. The census runs on the node the hook
itself runs on, by absolute path, so a version manager's `node` shim on PATH that refuses an
untrusted directory never stops it (under bun: the first `node` on PATH outside a shims directory).

The census is skipped after a tool that cannot write the repository, by an explicit list of tool
names: read, grep, find, ls, align, agent_list, agent_models, agent_transcript, agent_wait,
team_list, team_inbox, team_roster, link_inbox, link_members, link_offers and spec
(§app.spec-lookup/spec-tool). A skipped call neither looks at the tree nor moves the census's baseline; what changed
while it ran is taken in before the next call that can write, like any change between calls. Shell
commands are never skipped.

## §tools.spec/worker-landed — A finished worker names the § its changes landed in

When a code-writing worker that a spec-on session started (pi or Claude Code, plain, sandboxed,
hosted or a team member) settles, its summary carries one line after the worker's answer (after the preview, before the
notice, when the answer is cut), so the answer's first line still opens the report: "Spec: this
worker's changes landed in §a, §b (+N more)", with at most 5 §, followed by "; unclaimed: x, y
(+N more)" (at most 3 files) when some of its changed files in the boundary have no claim (with
none mapped: "Spec: this worker's changes landed in no claim; unclaimed: …"). The summary is the
same text everywhere a settle reaches: the parent's `subagent-complete` message, `agent_wait`'s
result, and a team member's completion routed to its coordinator. Its changes are the files its
own census counted (§tools.spec/census-note) since it started: what another process changed
between its calls is not among them, and a file it changed back drops out at its next census. The § are those its
census mapped them to, with the draft it worked in when it had one. No line when none of its own
changes is in the boundary or mapped by a claim, when its census never ran, and for a worker
without the census (read-only, remote, or started before this change). It is the same line at
every settle of that worker, never a per-call note, and nothing checks or acts on it.

## §tools.spec/unread-landed — Once after the last edit, one line names the unread § the change landed in

At the first tool call after a session's last edit (a call that can write but changed nothing of
the session's own, after one or more that did), the `[spec census]` note carries one line naming the
foreign § the session's own changed files landed in that the session hasn't read: "Unread § your
change landed in: read first §a, §b; lower-ranked: <command>". It is the same in pi sessions, pi
workers and Claude Code workers. The § come from `census --changed --related` (with the task's draft
when it has one), in census-rank order (§tools.spec/census-rank), keeping only those a session's own
changed file lands in: at most 10 are marked read first, the first of that order whose relevance is
at least 0.036 or that have a stale literal, so a § that only shares a broad changed file with many
others is not asked for. Every other one is left to the census, never dropped, and never counted,
so the line asks for the § it names and no others: "lower-ranked:" is followed by the exact census
command the line came from (`node "$core/sova-spec.mjs" census --changed --related` with the same
`--root`, `--base`, `--own-base` and `--spec`), whose output names each of them, so the line stays
short however many § the change touched (under 500 characters for 25 touched § with short ids).
With none marked read first, it reads "none read first; lower-ranked: <command>".
A § with a stale literal says so beside its id: "(still states 12)". A split topic
(§tools.spec/split-topics) is one entry under the topic's §, never one per part, with its best part
(§tools.spec/census-rank) beside it when a part is touched: "§U (best part §P)", or "§U (best part §P; still states 12)"; a read of the topic or of
any of its touched parts counts as reading it. A § the session ran
`sova-spec.mjs read` on, by its literal id in any of its shell commands so far (a read of a shell
variable counts every § that command spells), or read with the `spec` tool's `read`
(§app.spec-lookup/spec-tool), counts as read; a §
the task created is never listed, nor one only another process's changes landed in. The line is
said once per set of landed §: it stays quiet until a later edit changes that set, and says nothing
when every one of them was read. A call that edits never carries it; a tool the census skips
(§tools.spec/census-note) is not the call after the edit, so the line comes with the next call that
can write. Like every census note it checks nothing and holds nothing: the turn still ends when the
model stops (§tools.spec/no-turn-end-check).

## §tools.spec/write-guard — The direct-write note judges the files, not the command

The census note's write guard says "you wrote the current spec directly (<files>): undo it" for a
current-spec file (`manifest.json` or a file under `claims/`) that a tool call changed by hand, the
same in pi sessions, pi workers and Claude Code workers. An edit or write tool on such a file is
always one. For a shell command, the guard looks at each current-spec file the call changed and
never at the command's text, so a wrapper script, an alias or a shell function is judged like the
tool it runs. A changed file is not a hand write when:

- its bytes are what a promotion wrote: their SHA-256 matches the hash a promotion receipt
  (`promotions[]` in a draft's `draft.json`) records for that file;
- a merge, rebase, cherry-pick or revert is in progress in that work tree;
- its bytes equal the file at HEAD or at the default branch's tip.

Any other change, `sed -i` on a claim file for one, still gets the note. Each promotion receipt
records, beside the files it wrote, each file's SHA-256 after the write (null for a file it removed).

## §tools.spec/census-created — `census --changed` counts § created since its base as the task's own

`census --changed --base <rev>` (the base is `HEAD` without the flag) treats a § the spec lacks at
`<rev>` and has now as one the task created: the same set `foreign --base <rev>` reports as
`created`. "Now" is the `--spec` draft when one is given, otherwise the working tree's
`.sova/spec`, so a § the task promoted and committed after `<rev>` counts as its own just like one
still in its draft. Such a § is never in `census.foreign` or the `foreign-summary` note, gets no
`touched-foreign` note, and its `touched` entry (with `--related`) says `created: true`. A § that
existed at `<rev>` stays foreign however the task changed it. With `--own-base` revisions, a §
absent at every one of them is the task's own as well.

## §tools.spec/census-rank — `census --changed --related` ranks touched § by the changed lines

`census --changed --related` ranks the foreign § the changed files land in by the change's own
lines. From the added and removed lines of each changed file a claim maps (`git diff -U0` against
the base; an untracked file's lines all count as added) it takes code-shaped names (with an inner
capital, `_`, `-`, `.` or `$`, or all capitals), the text of short string literals, and numbers of
two or more digits. A § scores the sum of the weights of the distinct ones its passage (heading,
prose, backticked tokens and fenced examples) contains as whole names, each weighing more the fewer
of the spec's passages contain it, as `where` weighs a file's tokens (§tools.spec/where-lookup). A
string or number the change removed and didn't add back that a § still states is a `stale` literal
of that §. A § that lands only through a broad file shares that file with many others, so its score
is divided by its `fanIn`: of the changed files it lands in, the fewest foreign touched § any one of
them lands in, and by the heaviest weight a name can have (the log of the passage count plus one),
so the same relevance means the same in a spec of any size: 1 is one name no other passage holds,
landing through a file no other touched § maps. That quotient is its `relevance` (rounded to 3
decimals). `census.rank` lists each
foreign touched § once, best relevance first (an equal relevance puts the higher score first, then
the § mapping fewer code files, then goes by id), with its `score`, `fanIn`, `relevance`, `reason`
(the matched names, heaviest first) and `stale` literals; `census.readFirst` is its first 10 whose
relevance is at least 0.036 or that have a stale literal, and `census.named` every other one, so each
is in exactly one of the two. The text output prints a
`read first (ranked by the changed lines):` line, each § with its heaviest names and stale
literals, and a `named:` line. A split topic (§tools.spec/split-topics) is ranked once, as one
passage under the topic's §: any touched part puts it in the rank, landing in every changed file its
touched parts land in; its text is the topic's with all its parts', the passages that weigh a name and
the fan-in count topics, never parts, and the code-file tie-break counts the topic's and its parts'
files together. Its rank row adds `parts` (its touched parts), `files` (the changed files they land
in) and `part`, the touched part whose own text holds the heaviest of its own files' changed names
(first in its summary's order on a tie). Each touched part keeps its own entry in the touched list,
carrying its topic's rank. Nothing in the ranking knows a project: the names come from
the diff and the spec. A rank is a literal match, never proof that a § is or isn't affected; without
`--related` the census does not rank.

## §tools.spec/census-ignored — Whole-tree `census` leaves out what Git ignores, and only that

`census` without `--changed` counts the files under the manifest boundary. When the project root is
in a Git work tree, a file Git ignores there (its `.gitignore` files, `.git/info/exclude` and the
user's global excludes: dependencies, build output, caches) is not counted unless a record's `code`
maps it, and `census.ignored` gives how many were left out, with a `census-ignored` note. Git's
ignore rules never hide a tracked file, even one an ignore pattern matches, nor an untracked file
Git does not ignore: both are counted as before. Outside Git, when Git cannot run or answer, and when
an enclosing repository ignores the whole project, no file is left out and `census.ignored` is 0.

## §tools.spec/mode-reading — Spec mode teaches contents first, then one passage

The spec minor mode's guide is two parts, plus `AGREED.md` for chats (§tools.spec/writing-on-demand): a short part that rides
every turn and the writing procedure, handed over once when the agent starts to change behavior or
at the first tool call touching a draft holding an agreed list.
The short part teaches finding your way: search, read, verify each claim in the code it lists (where
claim and code disagree, the agent says so), and cite a file or commit for every finding, reporting
the product, not the procedure; the writing procedure holds the full reading steps below again, with
everything about writing. Together they teach the pull path. The agent finds its roots with `where`: 3–5 of the
task's own words as a topic (§tools.spec/where-topic), or a path or name; when no hit fits it tries
other words once, then `map`, which also orients a task spanning a whole area. It looks at a root's
neighbours with `toc` (`--dir out`, or `--dir down` for an area) before reading them, and runs `impact --near` on any claim it will change. It then reads each root, and each passage it
needs, with `read`: every `requires` line whose "what" doesn't rule it out, and any other line
touching the task. The first `read` brings the frame; later reads add `--no-frame`. A link it didn't read is
unread, never absent, and "uninvestigated" is unknown, not none. A foreign § its change touched is
read with `read`. `packet` and `scope` stay listed, in the writing procedure, for whole-chain
machine inspection, not as a reading step. Every command either part spells is one the shipped tools
parse, with the flags it pairs with it. The short part says in one sentence that a `spec` tool, if
offered (§app.spec-lookup/spec-tool), runs these same reads without a shell, and keeps its one shell
line, which the write tools still need; a code-writing worker's spec brief says the same after its
trusted-tools line. Before changing a rule the agent checks its current choices; `read` with
`--history` shows replacements. The writing procedure and the handoff to a spec writer cover new
tradeoffs from discussion, Align and explicit delegation (§tools.spec/decision-entries). Pass the
project-safe facts once: the choice and its reason apart from the recommendation and its rationale,
each with its known source. No extra question, approval or search through old chats.

That shell line sets `$core` to
`$SOVA_SPEC_CORE` when it is set and not empty, else to the agent dir's
`extensions/spec/core` (`$PI_CODING_AGENT_DIR`, a leading `~` expanded, else `~/.pi/agent`), and it
reads the same in every chat and every version, so an update never changes a chat's prompt.
Sova sets `SOVA_SPEC_CORE` in each local chat process to the spec tools in that chat's own copy of
its code (§app.chat-processes/code-generations), and each of the chat's helpers (pi, Claude Code,
team members) gets the same for the copy it runs; the sandbox lets it through. The census and the
writing procedure's hand-over read the tools from the same place, so a chat's instructions, its
census and the tools it runs are always one version, whatever the pi folder links to. The exceptions use their agent dir's: a worker on its
worktree's own agent dir (§chat.worktrees/worktree-config), which runs that tree's own tools, and
a remote target, which never receives it and finds its own machine's tools or says it has none.
Sova never lets it leak: a server ignores one it was started with, and its tests never inherit a
chat's.

The procedure requires a verification note per changed promise (`evidence --note`,
§tools.spec/land). Landing picks doc-only cases per record; a test bars `--doc-only` without the
draft tool's cases. A decision rewrites its promise in place (§tools.spec/rewrite-in-place). Drafts
become official at landing; fix returned drafts without committing (`refresh` for clashes,
§tools.spec/draft-refresh). Branch commits can include drafts for pull requests. Land sets them
aside locally; only official spec reaches the default branch. Edit kept drafts uncommitted; merging
the default branch in is safe. Where nothing lands branches, keep drafts uncommitted (ignored in the
main checkout even across branch switches, §chat.worktrees/drafts-never-land,
§tools.spec/main-checkout-drafts) and run `land` once, after any review, before the last commit;
PROMOTE.md keeps the manual path. For Git conflicts follow the census note. `agree`
(§tools.spec/agree-command) is only for a decision the user made in the chat, and a Land is never
agreement. Its step for behavior no claim covers says that when the user decided it in the chat, the
agent runs `agree` on it right then, before the first code edit, not at the end; a worker's spec
brief carries that step too. The exemption from drafts is decided from passages read, and the census
note's `No draft yet` line says the same. While coding, the guide relies on the census note
(§tools.spec/census-note), with no rule of one file per edit and no census run by hand. Before
finishing it reads each § the census note's unread line (§tools.spec/unread-landed) marks read
first; its command lists the rest. Before landing the chat or its writer compares affected promises
with the implementation; where the done mark needs the review (§tools.spec-agreed/check), the
reviewers do, and the chat's own comparison doesn't replace theirs. Update only approved changes and
differences shown on the card (§tools.spec-agreed/differences-card), ask before correcting
pre-existing drift and flag shortfalls for decision rather than silently weakening promises. With
spec on, use `spec_review` per § and version (it is listed only then, §app.spec-lookup/spec-tool),
and its description says the same rule; repeat after edits and record intent separately. The guide
names no project's merge process: report what wasn't verified, and don't call a branch done or ready
to land until each changed promise has its note. It says too that a draft its branch landed without
lands with that branch's next Land. Its go-ahead paragraph says that the task's go-ahead covers its
drafts and notes, and the user's go-ahead to build or merge covers committing the docs with the code
on its branch, never asked for separately; where the user said not to commit, nothing is, and the
chat says what is ready. A worker is told that its branch's landing makes the drafts official, to
record its notes in its draft, and to commit only when its brief says to, and then only on its
brief's branch, never by landing on the default branch. A worker's spec brief lists `where`, `map`,
`toc`, `read` and `impact --near` among its read-only commands. The short part rides every turn, so
a test caps its word count a few words above its length (320), and growing it is a deliberate
change; the writing procedure has a cap of its own (1290).

## §tools.spec/no-turn-end-check — A turn ends when the model stops

Nothing checks a reply for what it says of the spec. It carries "Also updates §X: <what>" (below)
and, where the chat keeps an agreed list, that list (§tools.spec-agreed/list), the one line saying
the work was checked and all of it is met, when that is so, the list **Fixed back to what you
agreed** when something was, and, when no card carries them, the lists **Choices made**,
**Reworded** and **Still open** (§tools.spec-agreed/differences-card). The agent's instructions ask
for these; no `Also changes:`, `Plumbing:`, `Deferred:` or `Spec check override:` line is asked for
or checked. A turn with spec on ends when the model stops, as one with spec off does: nothing
re-prompts it, and ending a turn adds no warning, toast, hidden note, session record or card about
its spec changes, in a pi session, a pi worker or a Claude Code worker. No worker ledger passes to
the parent. In Sova each actor's own session can keep draft changes, and Sova the reviews of a piece
of work (§tools.spec-agreed/review-record), as they happen, for Session detail
(§app.subagents-pane/spec-tab); reading those records neither checks nor resumes a turn. The one
line a finished worker's summary carries naming where its changes landed (§tools.spec/worker-landed)
is read from the worker's census state, checks nothing and asks for nothing. A Claude Code worker is
a pi worker and gets the pi worker's census, never a hook of its own. A foreign § (one that existed
before the task started) whose text the task's change contradicts, or where it changes what a user
sees beyond that text, is updated in the task's draft without asking, the task's go-ahead covering
it, and listed in the reply or report as "Also updates §X: <what>". This permission covers the
approved change, not a pre-existing discrepancy (§tools.spec/mode-reading). Spec mode stands alone:
its guide, notes and tools never rely on any one lander, Sova's merge queue included: a branch's
drafts become official when it lands, by whatever lands it (the draft tool's `land`,
§tools.spec/land), and before it calls that branch done or ready to land a session has a note on
each promise it changed; with spec mode on, in any project, that is what ready means, and the user's
go-ahead to build or merge covers it. In the web app, an older reply shows any closing lines it was
written with, as written, and an older session's spec-turn records draw nothing.

## §tools.spec/promotion-integrity — Publication and its receipt recover together

A promotion includes both the selected current-document changes and its promotion receipt in
one recoverable operation. Failure leaves either the prior state, the complete recorded state,
or an explicit pending transaction; it never silently publishes without its receipt. Evidence
revalidation checks required implementation inputs and retained logs. Superseded evidence stays
in history but does not remain an active orphan warning after a valid replacement.

## §tools.spec/span-promotion — Promotion merges per declaration, not per file

Promotion compares base, current and draft per declaration (an H1 lede or an H2 span), not per
claim file. When current and the draft both changed one claim file, the draft's changed
declarations are applied and current's other changes are kept, unless a declaration was changed
on both sides differently, or deleted on one side and changed on the other: that still stops as a
conflict, and neither side's prose is dropped. Bytes outside every declaration (text before the
lede, blank lines after a span) merge as the gap they sit in; a gap changed differently on both
sides is a conflict. New declarations that both sides inserted after the same kept declaration
are placed in a fixed order: each side's run stays together, and the run whose first identifier
sorts first comes first, so the bytes don't depend on which side landed first. A file whose kept
declarations were reordered, that holds a carriage return, or whose graph on any side doesn't
load, is still compared as a whole file. A merged file must read back as exactly the declarations
it was merged from, byte for byte, or the promotion is refused as a conflict and nothing is written.

## §tools.spec/git-merge — A Git merge of spec changes conflicts only on the same promise

Two Git branches that each promoted spec changes merge without a conflict unless they changed the
same promise. `.gitattributes` routes the claim files through the draft tool's `merge-claims`
driver; Git needs it defined once per clone, and the setup names no project path but the tools' own.
A version 1 project also routes `manifest.json` through `merge-manifest`. A version 2 project,
Sova's among them, routes neither `manifest.json` nor its record files through a driver: Git's own
line merge merges them, and an older branch whose `.gitattributes` still names `merge-manifest` gets a
conflict from it, never a quiet merge (§tools.spec/record-layout). `merge-claims` merges a claim file per declaration
the same way promotion does (§tools.spec/span-promotion), with the merge base, ours and theirs in
the roles of base, current and draft, so the merged file has the bytes the two promotions give when
landed one after the other in one tree, in either order. The driver finds declarations from the
file's own H1 and H2 headings, without loading the graph. A declaration both sides changed
differently is merged block by block: a block is one list item with its wrapped lines (a nested
item is its own block), one table row, one line of a fenced block, one paragraph, or one blank
line. It merges when the two sides changed different blocks, next to each other or not; both
sides' changes then stand in the merged declaration, which no promotion produces. When both sides
changed the same block (on the same line of it or not), added blocks at the same place, or one
added a block directly before a block the other changed, or a gap changed
differently on both sides, a declaration was deleted on one side and changed on the other, the file
can't be cut per declaration (no declarations, a carriage return, kept declarations reordered), or
the merged file doesn't read back as the declarations it was merged from, the driver writes Git's
own line merge with its conflict markers, so both sides' prose stays in the file (a declaration
merged block by block shows its markers around whole blocks), and Git reports the file as
conflicted; its refusal (`claims-conflict`) then gives §tools.spec/conflict-recovery's
recovery in the same words, with the project's default branch.

A record's place doesn't depend on the order changes landed in. With every record in
`manifest.json` (format version 1, §tools.spec/record-layout), promotion and `merge-manifest` put a
record that is new to the manifest right before the first record of its own area (its identifier up
to the `/`) that sorts after it, or else right after that area's last record; the first record of an
area goes right before the first record whose area sorts after its own, or last. Records already in
the manifest keep their place. With records beside each claim file (format version 2), a record's
place is its area's record file, in identifier order; Git's own line merge merges those files, so
two branches changing different fields of one record combine, and `foreign --landing` lists that
record as hand-resolved. As a driver, `merge-manifest` refuses sides in different layouts
(`layout-mismatch`), leaving Git's conflict; run by hand during the merge, it merges a format 2 side,
a conflicted record file or a mixed tree per record from the merge's own commits (merge base, ours,
theirs) and writes the default branch's layout.

## §tools.spec/conflict-recovery — A spec conflict has one recovery, said the same way everywhere

A promotion conflict within one tree (current changed a declaration the draft changed too) is
refused with what PROMOTE.md says: move the draft onto current with `refresh` and rewrite each
declaration it marks (§tools.spec/draft-refresh), or revert those declarations in the draft's
`spec/` to their `base/` text and promote the rest, or start a new draft from current; it never says
to edit the draft's `base/`. A Git merge that leaves the spec conflicted (a `claims/*.md` file, or a manifest key
`merge-manifest` refuses), whether or not the manifest merge driver already merged the manifest,
has one recovery, given in the same words by PROMOTE.md and by the draft tool's refusals: take the
default branch's whole spec with `git checkout --no-overlay master -- .sova/spec/manifest.json
.sova/spec/claims` (never `--ours` and never one file at a time: the driver may already have
merged the manifest, and the branch's other claim files would then lack their records), commit the
merge, promote the branch's drafts again with the same `--id`s (re-recording evidence that `status`
calls stale; a draft that is gone is re-applied in a new draft from current), then commit the
claims. Followed literally, it leaves a spec whose graph loads and a re-promotion that lands on the
first try. With records beside each claim file (format version 2, §tools.spec/record-layout), where a
conflicted record file goes through `merge-manifest --write` first like the manifest, the recovery
is per area instead: take the default branch's copy of only the areas that clashed, each claim file
with its record file (`git checkout --no-overlay master -- <area>.md <area>.json`, never `--ours` and
never one of the pair alone), commit the merge, and promote again only the branch's changes to those
areas, the same way; the branch's other areas keep their changes. The refusal names the project's own default branch where PROMOTE.md says `master`.
`merge-manifest`'s `manifest-conflict` refusal carries it, so does `merge-claims`' `claims-conflict`
(§tools.spec/git-merge), and so does a promotion refused because
spec files are still unmerged in Git's index (`spec-merge-conflict`) or because the current spec's
graph does not load (`current-invalid`).

## §tools.spec/record-layout — A spec's records live in one list or beside each area's file, and every tool reads both

A spec keeps each promise's record (its kind, labels, links, code and agreement) in one of two layouts,
named by `formatVersion` in `manifest.json`. In version 1, `manifest.json` holds the project settings
and every record under `claims`. In version 2, `manifest.json` holds the same settings and a `claims`
string saying where the records went, never an object, and each area's records sit beside its claim
file, `claims/<path>.json` beside `claims/<path>.md`, placed by identifier exactly as its declaration
is: a plain JSON object of § identifier to record, identifiers in code-point order, two-space indent
and a trailing newline. An area with no record has no record file. A record holds the same value in
either layout, so evidence recorded against one stays valid in the other.

Every spec tool reads and writes records through one shared module, `core/layout.mjs`: the core's
commands, the draft tool (which the merge queue's docs step runs), the review tool and Sova's own spec
readers. Each gives the same answers on the same spec in either layout. A promotion writes in the layout
of the tree it promotes into, and a draft keeps its own. A script that can't import the module runs
`sova-spec.mjs records [--at REV] [--id §x]… --json`, which prints `{layout, meta, records}` and never
writes. A guard test fails any new code outside the module that reads records from `manifest.json`
itself; its allowlist only shrinks.

A spec that holds records both ways is mixed: a version 2 `manifest.json` whose `claims` is an
object, or a version 1 one with `claims/**/*.json` record files beside it. Every command refuses a
mixed spec with `layout-mixed` (exit 2; the bounded views as their `cause`, with the fix as their
`message`) and names the one command that finishes it: `merge-manifest --write` while a Git merge is
in progress, else `migrate --write` (with `--draft NAME` for a draft); a `manifest.json` a Git merge
left unparsed (its conflict markers) names `merge-manifest --write` the same way. A record file is read whatever
its name when its claim file sits beside it (an area may be called `secrets`), by the core, the draft
tool and the review policy too; its directories are still checked as before.
In version 2, `check` also refuses a record in a file its identifier doesn't place it in
(`record-misfiled`), an identifier with a record in two files (`record-duplicate`), a record file
with no claim file beside it (`records-orphaned`) and a record file that isn't a JSON object
(`records-unreadable`). Because version 2's `claims` is a string, an older branch's `merge-manifest`
driver refuses it and Git reports a conflict, instead of quietly merging a version 2 default branch
into a version 1 branch.

`sova-spec-draft.mjs migrate [--reverse] [--drafts | --draft NAME] [--write]` converts a spec from
version 1 to version 2, or back with `--reverse`. Without `--write` it only previews. It refuses while
`.sova/spec` has uncommitted changes, a promotion is pending or the drafts lock is held, and refuses
to finish unless every record, the project settings, and `check`'s declarations, counts and graph
are the same before and after. With `--drafts` it converts every draft too, and each draft's
`status` and `diff` stay as they were; it keeps each draft's old files so `--reverse` can restore
them. On a mixed spec it finishes the move, and refuses a record that differs between the two places.
No existing project is converted unless someone runs it. A project that starts its spec with the
draft tool (`new` where no spec exists) starts in version 2: the draft's `manifest.json` is
`formatVersion` 2 with the `claims` string, and each record it gains goes beside its claim file.
Sova's own spec is in version 2.

## §tools.spec/agreed-promotion — An agreed promise lands in the main spec before it is built

A behavior or surface record may carry `agreed: {by, at, source}`: who made the decision it records,
when (an ISO date, optionally with a time), and where that go-ahead can be found (`source`: a
non-empty, single-line reference of at most 200 characters, such as a transcript and message id, a
review comment's address or a meeting note). A promotion that gives a record an `agreed` current
doesn't have, or replaces current's, is refused (`agreed-unsourced`) when the new `agreed` has no
`source`, or a `source` that is a description rather than a reference in the form `agree` takes
(§tools.spec/agree-command), and refused (`agreed-source-unresolved`) when that source is a
`pi-session:` reference that does not resolve to a user message as `agree` checks it; an `agreed`
current already has, kept as it is, needs none. It names who decided and when, not that they read
the record's current words; no tool checks what the prose means. While a difference is open on the
record (§tools.spec-agreed/open-findings), its `agreed` stamp is shown as older than the text, never
as simply agreeing with it. No wording of the promise does that. A later promotion may reword the
prose and keep `agreed`. A change of meaning needs a new agreement: the go-ahead of the task that
changes it is that agreement, with `by` set to whoever gave it, and it replaces `agreed`: a
promotion may replace the `agreed` of a record current already has only when the same promotion also
changes that record's prose and the new `at` is not earlier than the old one. A promotion that
changes `agreed` on unchanged prose, or that removes it without deleting the whole record, is
refused, so the later build updates the same record and still says who decided, and nobody re-stamps
a decision silently. A record with `agreed` and no `code` may be promoted on doc-only evidence, as
notes and sections are: that records the decision, not that anything was built. A record reads as
built only when it has `code` and the `evidence` label `reviewed` or `verified`, so doc-only
evidence for an agreed record that declares either one is refused, and an agreed record that maps
code still needs commit or snapshot evidence of that code. An `agreed` that is not an object with a
non-empty `by`, a valid date `at` and, when present, a valid `source` and no other key, or that sits
on a note or section, is refused at evidence and at promotion. `agreed` is a record field, not a
label value, so a core that predates it still loads a manifest carrying it. When a promotion changes
an agreed record's prose but keeps the `agreed` current has, and a number or a backticked token in
that prose was added or removed, the promotion carries a note (`agreed-kept-on-change`, never a
refusal) naming who the kept `agreed` credits, and when, and the changed tokens: a change of meaning
needs a new agreement (§tools.spec/agree-command), while a rewording that changes no number or token
gets no note.

## §tools.spec/agree-command — One command agrees; the landing makes it official

`agree <draft> --id '<§id>'… --by <who> --verification <text>` writes the decision into the draft:
on each named behavior or surface it sets `agreed: {by, at, source}`, with `at` the current UTC time
to the minute unless `--at` gives an ISO date or time, and `authority: "accepted"`. `source` is
the environment variable `SPEC_AGREE_SOURCE`, set by whatever runs the agent to the message that
holds the person's go-ahead, or else `--source <ref>`; with neither, `agree` refuses
(`agree-unsourced`, exit 1) and writes nothing, so a stamp always says where its agreement was given
and an agent cannot attest an agreement it can't point to. While `SPEC_AGREE_SOURCE` is set, a
`--source` other than that same reference is refused (`agree-source-mismatch`, exit 1, naming the
reference and saying to omit `--source`). A source, from either place, must be a reference, never a
description: a scheme, a colon and a locator with no spaces (`pi-session:<session id>#<entry id>`,
which needs both ids, a URL, `chat:c1#m3`); anything else is refused (`agree-source-not-reference`,
exit 1). A `pi-session:<session id>#<entry id>` source must resolve: a session file in a Sova chat
home's flat `sessions/` (the chat's own home, named by the session id, first, then any other home's:
a helper's file is in its top chat's home) or under `$PI_CODING_AGENT_DIR/sessions` (else
`~/.pi/agent/sessions`), at any depth, whose name ends
`_<session id>.jsonl` or whose header line carries that id, holding an entry with that id of type
`message` whose role is `user`; otherwise `agree` refuses (`agree-source-unresolved`, exit 1, saying
it needs the id of a user message in that session, and naming both places). The homes root is the one
Sova uses, found without Sova: an absolute `$SOVA_CHAT_HOMES_ROOT`, else `$SOVA_CHAT_HOMES`, else the
folder the state root's `chat-homes.json` names, else Sova's default folder for that state root;
where Sova never ran there is none and only the agent dir is looked in. A `chat-homes.json` that is
there but can't be used (not JSON, the wrong shape, a newer Sova's, unreadable) is never read as
none: no home is looked in, and the refusal says the homes weren't searched and why
(§app.chat-homes/location). Every other scheme is checked for its form only,
for projects whose go-ahead lives outside pi. A process the agent's runtime started as a worker (it
sets `SPEC_AGREE_GIVEN`, empty when it had no reference to give) refuses any `--source` when it was
given none (`agree-source-not-given`, exit 1): it reports the records ready to agree instead. These
refusals write nothing. Its output names each record's source. A promise with prose in
the draft but no record gets one (an H1 is a surface, an H2 a behavior). An `agreed` this draft
already gave, by the same person, is kept, so a second run changes nothing. It refuses what
promotion would: a note or section, an id with no prose in the draft, a record current already has
agreed whose prose the draft leaves unchanged, and an `at` earlier than current's. An `agreed` this
draft already gave is kept only when its `by` and `source` both match.

For each record that maps no code and is not labelled built, the same call records doc-only
evidence with `--by` and `--verification` as given. It promotes nothing and writes nothing to the
main spec: the record becomes official when its branch lands, with the rest of the branch's drafts
(§tools.spec/land), where the verification it recorded stands as the chat's note; its output says
so for each record. A record that maps code is only stamped. Without `--write` it only previews and
writes nothing.

## §tools.spec/align-agree — With align on too, the go-ahead is the Agree step

With the **align** minor mode and the **spec** minor mode both on, agreeing in align and changing
the spec are one act. When an `align` call sets an alignment implementing while spec is on, its
result text (never its `details`) ends with a paragraph telling the agent that this go-ahead is the
Agree step: before building, it writes each decided question that changes behavior as a promise in a
spec draft — a new claim, or the claim the question's `spec` names — records the decision on that
promise's record in the draft's `decisions` list (§tools.spec/decision-entries), with the ask,
chosen option, basis, who decided and who recorded it, when, the recommendation and its reasoning
apart from the reason for the choice, their respective sources when known and what it supersedes.
For a decision the user made, it runs `agree` with `--by` the person who gave the go-ahead and the
alignment's id in `--verification`, which stamps who decided before any code exists. Delegating a
choice to the model is not agreement to its answer. The records become official when the branch
lands (§tools.spec/land). A changed claim that already maps code keeps its new `agreed`
and decisions in the draft and lands with the build, and the build updates those same records. A
question that names no promise, or a target that is absent or ambiguous in the proposed spec — a
new claim the same draft adds included — leaves its decision unlinked and reported, never attached
by guess.

A new or replacement answer recorded while the alignment is already implementing gets the same
export instructions on that call for the same draft, with only the new answers, oldest first,
including one replaced in the same batch. It needs no extra question, confirmation or repeat of
the status change. This is not a new go-ahead and does not repeat the Agree step. Export takes the original facts from Align once, not another account
reconstructed by the writer.

**A card of differences has words of its own here** (§tools.spec-agreed/differences-card), in place
of both paragraphs, since what it decides is built already. They come when every question on it is
answered, or dropped with at least one answered, and when it is set implementing on the user's
go-ahead with some left open; never on a half-answered card without that. Where the work's record
couldn't take the release then, they come with the call that makes up for it. They tell the agent to
record each answer's decision once, intact, on its promise at the moment that promise's words are
settled: an accepted one when the promise says only what was built, a change only once its new
review found it settled, none while the branch's landing is queued or checking, and none for a
question left open. They carry the same decision records, only for the answers the user has released
(§chat.alignment/worker-handoff), each answer once; `get` on the card has those again once they are
acted on. Every other alignment gets the words above.

With spec off, or align off, nothing is added, and neither mode's prompt block carries this step:
it rides the relevant tool result. With align off, spec alone records a decision directly in its draft,
with the question's ask and chosen option when it has them; it creates no alignment and no card.
With spec off, align records its decisions in the session as it always has and needs no spec. With
both on, the alignment's answer and its basis are used once: the draft takes the decision from the
alignment, and no question is asked or recorded twice. What the align tool records is its own
whether or not spec is on; the spec step only exports it. When the session hasn't been told the
writing procedure yet, that result carries it after this paragraph (§tools.spec/writing-on-demand).

## §tools.spec/decision-entries — A promise's decisions: the answer, its basis and its replacement history

A behavior or surface record may carry `decisions`, a list of the product decisions that shaped it,
beside `agreed`; a record without it reads exactly as before, and the field is absent until a
decision is recorded. Each entry has a durable id, unique in the spec and never reused; the
decision's project-safe **statement**; the **ask** and **chosen option** when it answered a
question; its **basis** — `stated`, `accepted-recommendation`, `delegated`, `automatic` (with the
rule that made it) or `unknown`; who recorded it (`recordedBy`); its `at`; and the id of the earlier
unreplaced entry on this same promise it replaces in `supersedes`, if any.

- **Who chose**: `by` only for a person explicitly recorded. With `delegated` the user explicitly
  left the choice to the agent; there is no `by` and delegation does not stamp `agreed`. The model
  that chose (`decidedByModel`, only for a delegated or automatic decision without `by`) and the
  model that wrote it down (`recordedByModel`) are optional, each kept when reliably known.
- **Why that choice**: `reason` only when supplied, including for a delegated choice. Optional
  `reasonBy` requires `reason` and names its source; it is never inferred from `by` or the recorder.
- **What was suggested**: an optional `recommendation`, with `recommendedBy` when known and
  `rationale` only for why it was recommended. Both require `recommendation`. Neither acceptance
  nor rejection transfers the rationale to `reason` or credits it to the chooser.

The replaced entry stays in order. A decision's facts are fixed under its id: adding or changing
a reason, statement, ask, choice, recommendation, attribution, basis, person or time is a new entry
that names the old one in `supersedes`, never an amendment in place. No entry carries a quote, a transcript, a session or entry id, a local identifier,
or a rationale, approval, identity or basis nobody recorded; a missing basis reads `unknown`.

The writing procedure has the agent capture new tradeoffs as it records decisions from ordinary
discussion, alignment answers or choices delegated to it, without another question, form or approval.
Model attribution comes only from reliable runtime information for the action, never from routing
preferences. A writer records its own role, not itself as the author of advice passed to it. No
missing role or reason is filled in from settings, a commit, a private reference, matching words
or silence. A local home path in a new decision is private even inside quotes, markup or a label;
a project-relative path or a web address containing similar words is not a home path. Older
entries stay as recorded, with no backfill.

The reading tools project the list as structured data, never parsed out of prose; a draft author
writes it, and promotion, evidence and the round trip preserve it. An alignment decision enters a
draft only for the exact § its question names: the proposed spec, including a new claim the same
draft adds, must hold that record, and a missing, wrong or ambiguous target refuses the export and
leaves the decision unlinked rather than guessing. The import folds wrapped answers to one line.
When importing an otherwise safe answer from Align, the writer gets a warning naming any unsafe
optional recommendation, rationale, attribution or model field left out, not the private value.
A rationale and recommendation source cannot travel without the recommendation. Missing fields
are never reconstructed. A decision a spec writer records with align off
uses the same field, with the ask and chosen option when it has them; with both modes on the
alignment's answer and basis are used once, so no question and no decision is recorded twice. The
list is history, not verification: recording, replacing or re-reasoning a decision neither verifies
nor invalidates the promise's behavior, makes no check stale and writes no check.

## §tools.spec/writing-on-demand — The writing procedure reaches a session once, when it starts to change behavior

The spec mode's guide is in two parts, plus `AGREED.md` for chats, each one copy. The short part, `mode/spec-mode.md`, rides
every turn of every session and worker with spec on: finding your way (search, read, verify in
the code, cite files). The writing procedure, `spec/WRITING.md` beside `PROMOTE.md` (the agent
opens it as `$core/../WRITING.md`), holds everything about drafts, agreeing, evidence, promoting
and a worker's duties, with the same meaning those rules had when they rode every turn. The short
part tells the agent to read the procedure before its first edit that changes behavior.

The procedure reaches a session once per chat, at whichever comes first. The first is the agent
reading it itself: a read of a file named `WRITING.md`, or a shell command that prints one. The
second is the session's first `[spec census]` note of any kind. The third, with align on too, is
the `align` result that sets an alignment implementing, after its Agree step
(§tools.spec/align-agree). The fourth is, for a main spec-on chat, the first tool call whose input
or result text names a draft holding an agreed list (`agreed.md`): a `.sova/spec/drafts/<name>` path
(or the drafts folder alone, standing for any listed draft), such as a read or listing of its
`agreed.md`, `first-wording/` or `reports/`; a run of the draft tool on that draft (status, check,
diff, reworded, first-wording, evidence, decision, land, drafts, and the like; with `--root` or cwd,
a run naming no draft counts for the whole project), or the `spec` tool with that `draft`. A relative
path is tried under the call's folders (its cwd, a shell `cd` or `git -C`, `--root`, an edit's
folder) and every active worktree the chat tracks, deduplicated and capped. The path search is a
plain match over the call's input and result text, not shell parsing, so naming a path by accident
only hands it over early. That hand-over is attached to the tool's result
like the census note, before the chat's next step. This fourth hand-over happens for a main chat
only, never a worker; it does nothing for a draft without an agreed list, or once the chat has read
or been handed `AGREED.md`; with spec off nothing is handed. The census
note, the align result and that draft touch carry it as text appended to the tool result, headed as
the writing procedure, said once, with the file's path. The text comes from the copy beside the
tools the chat's `$core` line names: in a Sova chat, the chat's own copy of Sova's tools
(§tools.spec/mode-reading). When that file is missing, they carry only a one-line pointer to it.
After the session is compacted it is handed over again at the next of those moments, even if it
was read or handed over before. A chat's hand-over is followed by `AGREED.md`, from the same folder
and under the same rules: how the agreed list is kept and checked (§tools/spec-agreed), including
the notice when **End review** is off. A worker never gets that file
(§tools.spec-agreed/handout is its part). It never goes into the system prompt or the mode section, so a
Claude Code chat never restarts for it (§chat.mode-menu/minor-toggle-keeps-prompt).

A pi worker, a Claude Code worker included, gets it the same way through its own census
(§tools.spec/census-note), with the procedure's worker section first. A code-writing worker's spec
brief, when its prompt lacks the spec block, is generated from both parts by anchor, so it keeps
every writing rule a brief carried before the split. Its read-only commands include `where` and
`map`.

## §tools.spec/rewrite-in-place — A decision rewrites the promise it changes, where it lives

When a decision changes what a promise says, the writing procedure has the chat rewrite that
promise where it lives: its own sentence in its claim file, under its own §. The decision never sits
beside it as another paragraph — no passage under the promise saying what was decided later, and no
second copy of the promise elsewhere — so a reader who finds the promise finds what was decided, in
one place. The promise's own words change; its neighbours in the same file stay as they were, and a
decision that adds a promise writes the new one the same way, under the area it belongs to. A
decision that only records why something is done stays a note, as before.

The kept check makes one sentence of the procedure redundant — the one that had the chat set a
record's `evidence` label to what it did by hand — and this rule takes its place, so the procedure
holds one rule more and one sentence fewer (§tools.spec/kept-check, §tools.spec/mode-reading).

## §tools.spec/agree-source-relay — In pi, the go-ahead's message is handed to `agree`, and workers relay it

While the spec minor mode is on in a session that is not a worker, every command its bash tool runs
sees `SPEC_AGREE_SOURCE` set to `pi-session:<session id>#<entry id>` of the latest user message on the
session's branch at that call, so an `agree` it runs records the message the person typed. A
code-writing worker that a spec-on session spawns gets the reference in `SPEC_AGREE_SOURCE` and in
`SPEC_AGREE_GIVEN`: from a session that is not a worker, its own latest user message at the spawn;
from a worker, the reference it was given, unchanged; with none, `SPEC_AGREE_GIVEN` is set empty. A
process is a worker only when it starts with `SPEC_AGREE_GIVEN` set, a variable no session writes for
itself, so a session whose extensions reload in the same process still follows its latest user
message rather than taking its own earlier `SPEC_AGREE_SOURCE` for a given reference. A worker never
derives one from its own messages, which are its spawner's brief, not the person's go-ahead; one given
none runs `agree` only to be refused (`agree-unsourced`, or `agree-source-not-given` for a
`--source`) and reports the records ready to agree instead. With spec off, nothing is set. The spec mode's
writing procedure (§tools.spec/writing-on-demand) says where the reference comes from, that with `SPEC_AGREE_SOURCE` set the agent passes no `--source`,
that a source is a reference, never a description, and that an agreement nobody can point to is never stamped.

## §tools.spec/field-promotion — A record-field-only change lands on doc-only evidence

A promotion whose only change to an existing behavior or surface record is adding, changing or
removing its `embeds`, `core` or `notOwned` field may use doc-only evidence: such a change rewires what a reader
is handed, not what the code does. `about` belongs on notes (`check` warns when it sits elsewhere),
and a note's `about` change takes doc-only evidence as any note change does; a misplaced `about` on
a behavior or surface counts like the other two fields. Only means the record's prose (its span, and any bytes
outside spans attributed to it), its `code` list, its labels (`authority`, `evidence`) and every
other field read the same in the draft as in its base. The `--verification` text must say what was
read to decide the field: for an embed, both passages and the code that renders the embedded surface
inside the embedding one; for `about`, the note and its target; for `core`, the passage and why
every task needs it; for `notOwned`, the area, each owner and the code that puts each thing there. The tool enforces only that the text is not empty, never what it says. A field
change bundled with any other change to the same record is refused for doc-only evidence
(`doc-only-bundled`, naming what else changed) and needs commit or snapshot evidence, as any other
behavior or surface change does. A record that carries `agreed` follows §tools.spec/agreed-promotion
alone: a field-only change to an agreed record that maps code is refused for doc-only evidence
(`doc-only-refused`) and needs commit or snapshot evidence. Notes and sections take doc-only
evidence as before. Doc-only eligibility is judged by
the record's kind both in current (the draft's base) and in the draft: a record whose kind changes
qualifies only if both kinds allow it, so turning a behavior or surface into a note or section while
rewriting its prose still needs commit or snapshot evidence, as deleting it would.

## §tools.spec/draft-output — Draft commands say what the draft introduced, apart from what was there

`draft check` splits the core's findings on the draft graph in two: those the draft introduced
(absent from the core's findings on the draft's own base) are listed one by one (`introduced`, and
`coreFindings` and `frontier` hold only those), and those the base already had are counted by code
(`preexisting`); `--all` lists them too. A draft with no base, or whose base graph does not load,
counts every finding as introduced. So a draft that introduces nothing prints under 2 KB however
many findings the current spec already carries; the exit status is the same as before the split.
`new` reports the number of files it copied, their bytes and one hash over the copied tree; the
per-file list appears only with `--all`. A promotion preview or write gives, beside the merged
graph's warning count, how many of those warnings current does not already have
(`warningsIntroduced`), and names at most five claims whose mapped code changed under unchanged
prose, with their total count and the core `foreign --landing` command that lists every one.

## §tools.spec/draft-official — One rule says whether a draft is official

A draft is **official** in a work tree when every claim it changed reads, in that tree's current
spec, either what the draft says or what a promotion recorded in that tree wrote for it, other than
the text the draft started from (an earlier promotion its baseline already held speaks for nothing
it changed). Prose also counts when its blocks carry the draft's change: every block (a paragraph, a
list item, a table row, a heading; the units a Git merge of claim files merges by,
§tools.spec/git-merge) the draft added is there, and every one it removed is gone, as a merge of
another change to the same claim leaves it. A record's list of open differences
(§tools.spec-agreed/open-findings) is judged apart from the rest of the record. Until the draft has
landed it, the differences it added have to be there and those it took off gone, so a draft whose
only change is such a list hasn't landed before it has. Once it has landed, whatever other work
settles or finds on that record leaves the draft official; a later change of the draft's own list
counts again. A limit: a record two landings changed at once, whose list a merge from another work
tree with no receipt here then settled, can still read as not landed in the draft tool. A claim here
is one § id's record, read wherever the tree keeps it (`manifest.json`, or its area's record file,
§tools.spec/record-layout), or its prose, its declaration's span in its claim file; the non-blank
lines of a claim file outside every declaration, and each other manifest key, count as one claim
more. A draft changed a claim when its proposal differs from its baseline there. A promotion
recorded in the tree is any promotion receipt of any draft in its `.sova/spec/drafts/`, in the
draft's `draft.json` or kept for it in the work tree's receipt store
(`<git-dir>/sova/ landed-drafts.json`, where a landing marks a draft whose `draft.json` Git tracks,
§app.merge-queue/land): each promotion records, beside the files it wrote, a hash of each claim it
wrote as the draft said it and as it wrote it. So:

- a draft promoted as it stands is official, and so is one whose claim a later draft of the same
  tree reworded and promoted;
- a draft never promoted isn't, nor one whose claim a catch-up merge replaced with the base
  branch's text, a hand edit changed, or the draft itself changed again after its promotion;
- a merge that changes only other claims of the same files, or other blocks of the same claim, a
  merge of master into the branch included, changes nothing.

A receipt written before claims were recorded counts, for each id it names, what its own draft now
says there. The rule is one function of the draft tool, run on the drafts' and the spec's files
alone, with no Git and no other process. The tool's `drafts` and `prune --official`
(§tools.spec/draft-hygiene) and Sova's readiness (§chat.worktrees/readiness) call it, and so does
the merge queue's docs step (§app.merge-queue/run). The done mark asks whether the work has landed,
which is more (§tools.spec-agreed/check). A draft the rule can't read is never official, for each of
them.

## §tools.spec/declaration-cap — A claim over 6 KB is warned about, never refused

A claim's size is the UTF-8 bytes of its prose in its claim file: an H1 from its heading to its first
H2, an H2 from its heading to the next heading, trailing blank lines left out, as `read` and `toc`
count it. Its record's bytes in `manifest.json` or an area's record file never count, so a claim has
the same size in either record layout. The cap is 6,144 B, or the spec's optional top-level
`declarationCap`, a whole number of bytes of at least 1; any other value is a warning
(`declaration-cap-invalid`) and 6,144 B holds.

`check` gives the cap and how many declarations are over it in its counts (`cap`, `overCap`) and
each declaration's `bytes`, with no finding per declaration. `draft check` warns
(`declaration-over-cap`, with `bytes`, `cap` and `was`, its size on the draft's base, absent for a new
claim) for each declaration the draft takes from at or below the cap to over it, or makes larger while
it is over; one over the cap that the draft leaves as it was or shrinks is counted under `preexisting`.
Each warning says to split the claim by topic into sibling H2s declared right after it, the old §
keeping a short summary that `requires` them and ends in one line per part, `- §part — <its heading>`,
the shape search reads as one topic (§tools.spec/split-topics). A promotion preview or write gives the same warning for each selected
declaration it would land that way (`sizeWarnings`), and `land` gives the same `sizeWarnings` for the
records it lands (§tools.spec/land). None of them refuses anything or changes an exit status, and none
keeps a landing (`land`) from making the claim official.

## §tools.spec/split-topics — A claim split into parts is read as one topic

A claim cut into parts to fit the size cap (§tools.spec/declaration-cap) is a split topic when its
prose ends in a summary of its parts: at least two lines of the form `- §part — <the part's heading
title>`, outside fenced code and HTML comments, with only blank lines after them. The lines name, in
order, the claims declared right after the topic in the same file: the first line names the claim
declared right after the topic, and each later line the claim declared right after the one before.
Each part is an H2 with a record, the topic's record `requires` it, and its line repeats its heading
title word for word. The topic itself may be an H1 or an H2. A part that is a split topic itself
breaks the outer summary, so topics never nest. Nothing else marks a split topic: no record field
and nothing stored. Each command finds them in the claim files it reads, and a spec with none answers
exactly as it would without this rule.

Topic and name search (§tools.spec/where-topic), file lookups (§tools.spec/where-lookup) and the
census's ranking (§tools.spec/census-rank) treat a topic and its parts as one claim under the topic's
§, and name the part that fits best. `toc --dir down` on a topic (§tools.spec/contents-view) first
lists its parts, in its summary's order, in a group headed "parts (its summary lists them: search reads
them as one topic with it)", and an H1 topic's parts are not listed again as its children; `toc --dir
up` on a part first gives its topic, in a group headed "the split topic it is a part of", leaving out
the parent when it is that topic. `read` names a topic's parts in its JSON form
(§tools.spec/single-read). Every other command
(`check`, `packet`, `scope`, the draft commands, `land`) reads the parts as the claims they are.

`check` counts them in `counts.split` (`topics`, `parts`), present only when there is at least one
split topic. A claim that is not one but whose list of `- §claim — <title>` lines, outside fenced
code and HTML comments, was meant as a summary has a broken summary. A list counts as meant when one of
its lines names the claim declared right after it and another repeats, word for word, the heading of a
claim declared later in the same file; or when the list that ends its prose opens with at least two
lines naming the claims declared right after it, in order, as when every part was renamed. Here the
list is the one that ends its prose, or, when its prose ends otherwise, every such line in it. `check`
then warns `split-summary-broken`, naming the claim and why: its list is not the end of its prose; its
summary does not list the claim declared after it first; it lists only one part; a part is not the
claim declared after the one before it; a part has no record; a part is not an H2; the claim does not
require a part; a line's title is not the part's heading (both quoted); or a part is a split topic
itself. The warning adds that the claim is not read as a split topic, so search and lookups list it and
those claims separately. Like `check`'s other warnings it makes the exit 1, never 2, refuses nothing
and changes no search or lookup answer. Any other list is not a summary and draws no warning, such as one
naming claims elsewhere or out of order, or one in fenced code or an HTML comment.
One known limit: a list of what a claim requires that names exactly the claims declared right after it,
in order, in its own words, warns like a summary whose parts were all renamed.

## §tools.spec/draft-hygiene — Drafts left behind are reported, and only an approved list or confirmed-official drafts are pruned

`draft drafts` reads every draft of the project (`--worktrees`: of every Git work tree of its
repository too) and writes nothing. Each draft gets its age (days since its last activity: made,
evidence recorded or promoted), one state with the reasons for it, and a suggested action:
`landed` (an id is still pending while its implementation is on the default branch: a commit its
evidence names is in that branch, or the work tree's own branch was merged into it after the draft
was made) suggests promote; `promoted` (every id is already current, or was promoted by this draft
before current moved on), `superseded` (nothing pending, and an id current changed differently) and
`empty` (it changes nothing and is older than the age limit) suggest delete; `old` (pending, older
than the limit, 7 days unless `--days N`), `active` and `unreadable` suggest keep, `landed` with
the ids whose evidence must be re-recorded first. Each draft carries the rule's verdict,
`official` (§tools.spec/draft-official; false for one it can't read), and its ids sort by it: an id
the rule calls official counts as current, so a draft a later promoted draft reworded reads
`promoted`; any other is pending or in conflict. Each draft also lists `promotedConflict`: the ids
in conflict that it promoted before, which count as current in its state but are not official. A
draft Sova's merge queue landed (its `landed` receipt, in `draft.json` or the worktree's receipt
store, §app.merge-queue/land) whose spec is still, by hash, what landed reads official and
`promoted`, never pending, though the branch folder's own spec never got that landing's docs
commit; `status` then reads each of its ids already current, with where it landed. A
draft made unofficial only by a claim outside any § (a manifest key, a claim file's lines outside
its declarations) names no id and reads `active`. A reader that holds work until its drafts are
official reads `official`, never the state. The default branch is the one
`promote` names (origin's HEAD, else `master`, else `main`); a project without Git gets no `landed`.
It exits 1 when any draft is other than `active`.

`draft prune --approved FILE` deletes only drafts the file names, one per line, each optionally
followed by the `draftSha256` the report printed (one hash over its `draft.json` and `spec/`); without `--write` it only lists them. A name with
no draft, a hash that no longer matches (the draft changed after it was approved), or an
interrupted promotion refuses the whole prune, and nothing is deleted.

`draft prune --official` needs no list: it deletes only drafts the tool itself confirms are already
official, and keeps every other one. It reads each draft folder of the project's own drafts, or
with `--from DIR` of `DIR` (copies kept outside the project, such as the drafts the merge queue pins at approval),
against the project's current spec by the same rule (§tools.spec/draft-official), with no Git; in
the project, under the same lock and refusal of an interrupted promotion as an approved prune. One
that changes at least one claim, every one official, is deleted; one with a claim that isn't, one that changes nothing, and one
it can't read are kept.
Without `--write` either form only lists what it would delete and what it keeps, with why. No other
command deletes a draft, and none suggests deleting one that still has a pending id.

A promotion preview or write names, once, how many other drafts in its project are older than the
age limit, with the `drafts` command that says which are left behind.

A draft Land set aside is kept out of Git by an untracked `.gitignore` of exactly `*` in its folder
(§chat.worktrees/drafts-never-land). When the chat puts such a draft back in Git on purpose (`git add
-f`), the tool's next write to that draft (`evidence`, `agree`, `promote` or `refresh`) removes that
ignore file and says so (`kept-draft-tracked`), so its new files show to Git; the next Land sets it
aside again. The tool writes no Git state for it.

## §tools.spec/land — Landing makes every draft official in one step

`draft evidence <draft> --id '<§id>'… --by <who> --verification <text> --note --write` records the
chat's own short note on what it verified for those promises, bound to their record and prose as
the draft has them, with no commit and no files: allowed in a Git project, and never evidence a
manual `promote` accepts. The landing keeps that note as the promise's kept check
(§tools.spec/kept-check): beside the record in the spec it writes who checked it, when, at
`<rev>`, the record's and the words' fingerprints, each code file's state at `<rev>` and the
note's text, and its answer names each check it wrote. A record it leaves as a proposal gets none.

`draft land --commit <rev> --by <who> --verification <text>` takes every draft of the project and
every record each one changes that the current spec doesn't say yet (pending, in conflict, or
promoted before and said differently now). With `--draft <name>` (repeatable) it takes only the
drafts it names, the branch's own (§chat.worktrees/drafts-never-land), and leaves every other draft
as it is, unread: a name with no draft is refused, writing nothing, and its hash is over the named
drafts alone. A draft that already landed and was edited after (its promotion receipts say what it
wrote, §tools.spec/draft-official) lands again: a claim the current spec says exactly as that
draft's own last promotion wrote it takes the current text as its base, declaration by
declaration, so the edit applies instead of clashing with the draft's own landing, even where
another landing has since changed a different § of the same claim file; a claim changed in the
current spec by anything else since is still refused as before. A draft whose every such record is labelled
`candidate` is left as a proposal and named. Each other record needs a verification note from its
chat (a note, or the verification text of evidence recorded the old way) bound to the record and
prose it has now. Its evidence is recorded at `<rev>`: doc-only where doc-only evidence applies,
else the commit with the record's code files as they are there. Every refusal `promote` has holds
here too. Without `--write` it only answers. With `--write` it makes them all official in one go,
under the drafts lock: evidence and promotion draft by draft, and when any of it is refused or
fails, everything it wrote is put back, the current spec and every draft byte for byte, so nothing
has changed. One interrupted before it finished is put back by `recover --write`, and every other
write refuses until then. It never commits: it answers what it found (each draft with the promises
it adds and changes, the drafts left, and each problem with the draft, the §, a code and its fix),
the spec files it wrote, a commit message (a subject and a body listing what lands, the commit, who
and the verification), and one hash over the files under every draft's `spec/` (each named one's,
with `--draft`). With nothing
pending in any draft it answers that there is nothing to land and writes nothing, so running it
again, or after a manual promotion, changes nothing. It exits 0 when everything lands (or there is
nothing to land), 1 with the problems when anything doesn't, and 2 when it can't read the drafts.
Its answer also lists, report-only, each size warning its drafts' promotions give (`sizeWarnings`,
§tools.spec/declaration-cap): they never refuse a record and never change what it writes or its exit.

## §tools.spec/kept-check — A promise's kept check: "verified" means someone read these words against this code

A landing keeps, beside every promise it lands with a verification note, the check that note
makes: who checked it, when, the commit it was checked at, the fingerprint of the record it checked
and the fingerprint of the words it read (the two a note binds to, §tools.spec/land), each code
file's state at that commit, and the note's own text, so a reader sees what was checked and not only
that something was.
The check is kept in the spec, beside the record, in a file the record layout never reads as a
record and that the record's own fingerprint never covers, so a check can never certify itself and
every reader of records and prose reads the spec as it did before.

The check's record fingerprint covers the record's behavior: its kind, labels, links, code, every
other record field, and the words it reads. It leaves out the record's three metadata lists:
`decisions`, the history of the decision, `tests`, the names of the tests that show the behavior
(§tools.spec/named-tests), and `openFindings`, the differences still open on it
(§tools.spec-agreed/open-findings). None of them is behavior a check verified, so with the behavior
fingerprint adding or replacing a decision, naming or renaming a test, or a difference being opened
or settled never makes a check stale. A record carrying none of these lists fingerprints exactly as
it always did, so a check written before either field existed still binds the same record and words.
A check an older landing wrote with the whole record's fingerprint — the installed landing that knew
neither exclusion — also still binds, but only while that whole-record fingerprint matches the
record exactly, decisions and tests included; a change to either list leaves that older check stale,
and the next landing that writes a check writes the behavior fingerprint. One limit: a check written
by tools from before the open differences were left out, on a record that already listed some, can
read `unchecked` until the promise next lands, though nothing it checked has changed. Draft
integrity is unchanged: a draft's evidence still binds the whole record it promotes, history and
named tests included. A decision or a test name neither verifies nor invalidates a behavior: it
changes no label. A promotion that changes only a record's decisions, its tests or its open
differences writes no check, replaces none and keeps the check already beside the record.

Only a landing writes a check. A draft made from current carries none of current's checks into its
tree, so a draft can never show an old check beside new words, and each landing writes a new check
for each promise it lands. A promise whose check's fingerprints still match the record and the words
it reads now shows `checked <date> by <who>`, the check's day and who made it; one with no check, or
with one that no longer matches, shows `unchecked`, so an absent or stale check never reads as a
check. The mark prints in the label spot where a record's declared labels print: the contents
view's line, and `read`, `where` and `map`'s claim lines with it. The landing's own answer names,
for each promise it lands, the check it wrote, "checked <date> by <who> at <sha7>", and `check`
counts the promises that read `checked` and those that read `unchecked`.

`verified` means that check: the evidence label `verified` alone says nothing a reader can confirm.
`check` counts the promises labelled `verified` that have no matching check, and `map` prints that
count beside its other gap counts. A promise already labelled `verified` with no check behind it is
left exactly as it is: no check is invented for it, its label is not rewritten and its prose is not
changed for it, so the count makes the debt visible without pretending it was paid.

Named tests and their observed results are kept in the same check data beside the record, and are
not a check (§tools.spec/named-tests): a passing test never turns `unchecked` into `checked`, and a
failing one never makes a check stale. A record may also name tests in its own `tests` list; the
record's names and the check data's are read as one list, and neither the list nor the check data is
a check. The shared check
data holds the observations an ordinary landing has shared; an observation kept locally and not yet
shared is **local**, displayed as local, and is not in the shared check data.

## §tools.spec/named-tests — A promise's named tests and the results observed at a revision

A promise may **name tests**, independently of any run, in its record's optional `tests` list and in
its check data. Each name is the test's identity to the project's runner — exactly the string given,
when it is one printable line, at most 500 characters, with no space around it, never trimmed or
folded, so two names differing by one character, a trailing space included, are two tests — and
naming one says what shows the behavior, not that it ran. A record without the field names none, an
empty list names none, and the field is absent until a name is written; a behavior or surface record
may carry it. A `tests` value that is not a list, or a list holding anything but such a name, is a
record error at `check`, named by its record like a malformed `requires` field. A
result is written only by the project's **trusted runner** — the landing and its checks, the merge
queue's test run, or the project's own test run — and holds only the test's identity, passing or
failed, the revision it ran at and the day it ran; the spec tools never run a command found in a
claim's words, record or note. The trusted runner keeps each exact observation **locally at once**,
at the revision it ran, before any landing, and the project's Spec tab reads it there. The shared
spec receives observations only on the next **eligible ordinary landing**: that landing shares the
observations for the **prior revision only** — the revision they ran at — and writes none directly
to the default branch. A release, a direct write to the default branch, or a landing that does not
carry that revision shares nothing. A result is never guessed: a run that ran no test, an exit code
alone or another revision never yields a passing result.

An observation is one named test at one full revision on one UTC day: the same three together are
one result, and a failure at that key beats a pass recorded there, in any order.

Every reader reads the record's names and the check data's as one list: exact names, each once, in
code-point order. A name both give is one test, never two rows and never two results, and a name
only the record gives is still that promise's test. That union is what the project's runner is
asked to run and what its observations are matched against, so a run records a result for a
record's name as it does for one kept in the check data; results stay in the check data and the
local store, never in the record. A landing that writes a check also writes the record's names into
the check data beside any its evidence named, keeping every name already there; the installed
landing that predates this writes no names there, so the record's own list still shows them. A
record's list invents no result, no check and no label: a name it gives with no observation is
**missing**, never passing, and naming changes what is shown, never what ran.

**Routine coverage.** A test a promise names is run by Sova's routine runs of the runner —
`pnpm test`, `pnpm test:int`, `pnpm test:all`, the project's `test` verb and the merge queue's
checks (§app.server-runtime/test-tiers) — and never only by hand: the routine run runs the file the
test lives in, in the tier its cases belong to. A case that launches a child process runs in the
integration suite, never the unit one; a case that launches none may run in the unit suite. Its
identity is the original file and the title the real run printed, joined as `<file> > <title>`,
every nested title included, never trimmed, folded or matched nearly; a run through an import-only
integration entry still names the original file, and the entry's own path names no result. A
result is only what a real run printed for that identity, passed or failed: a count, a file's
exit, a sibling test's result, a skipped or todo case, a reused file or another revision yields
none, and no other run, suite or by-hand command stands in for those routine runs. A name no
routine run printed is missing, never passing; naming it starts nothing, and the spec tools run no
command.

A result belongs to the revision it names: at the revision read it is **passing** or **failed**; at any other
revision it is **stale** and names the newest revision its observations came from, with a failure
named over a pass when that newest day holds more than one revision; a named test with no result
is **missing**; some named tests with results and some without is **partial**; no named test in
the record or the check data is **no tests linked**. A test a record names while that promise's
check data wasn't read is **not read**, never **missing**: the name still shows, its results are
unknown, and no result is inferred from a file that wasn't read. A promise whose own check file, or
a folder holding it, wasn't read reads **not read** whether or not its record names tests; a partial
read keeps every promise whose check data was read at the state that data gives. An observation kept
locally and not yet shared is **local**, displayed as local
at the revision it ran, and never counted as shared or as current, only as that local observation.
A local failure is never hidden by a shared pass: at the same named test, full revision and UTC
day, the failure still wins. Any failure means the promise's tests are not all passing, and a
missing, local or stale result is never shown as passing. The results a landing has shared live beside the record in the file that keeps its
check, never in its prose or its record's `tests` list; a local observation lives in the local store and is
displayed there as local. Neither changes a promise or a check.
They are evidence of what ran, not a kept check: a passing test never turns `unchecked` into
`checked`, and a failing one never makes a check stale (§tools.spec/kept-check). A checks-only
landing, or a promotion of decisions or test names only, never discards the results or checks
already kept.

## §tools.spec/main-checkout-drafts — Drafts made on the default branch in the main checkout stay uncommitted

The draft tool's `new --write`, run in a Git repository's main checkout (never a linked worktree)
while it is on the default branch (`origin`'s HEAD when that branch exists here, else `master`, else
`main`), also writes an untracked `.gitignore` of `*` in `.sova/spec/drafts/`, and names it in its
answer (`localRule`). It ignores itself too, so `git add -A` there never stages a draft or the rule,
and the rule is never committed: drafts made there stay uncommitted on this computer
(§chat.worktrees/drafts-never-land). No Git setting changes and no project file is added.

- A linked worktree has its own drafts folder and gets no rule from `new`: its drafts stay ordinary files of
  its branch, which it may commit.
- Nothing is written where Git already ignores the drafts (Sova's own repository), nor where the
  rule is there already.
- Draft folders the checkout already tracks (old drafts on the main branch) are excepted by name
  when the rule is written, so Git never calls them ignored; one committed there after the rule was
  written needs `git add -f` once.
- Once written, the rule stays: if that checkout later switches to another branch, drafts there are
  still ignored.

## §tools.spec/draft-refresh — `refresh` moves a draft onto the current spec

`draft refresh <draft> [--write]` makes the current spec the draft's base: its `base/` becomes
current byte for byte, but for what only this folder has official, and its `spec/` is the
per-declaration three-way merge promotion computes (§tools.spec/span-promotion), so current's
changes come in beside the draft's own. A declaration both changed is written into the draft's file
as one block for the chat to rewrite: a line
`<<<<<<< current: <§id> changed here since the draft was made`, current's text, a line `=======`,
the draft's text, and a line `>>>>>>> draft`; a file that can't be merged per declaration gets the
block around the whole file, and a record or setting both changed keeps the draft's, but for its
list of open differences (§tools.spec-agreed/open-findings): there the ones either side added stay,
and one goes only when a side took it off. Promotion and a merge of two branches' records do the
same. Promotion and `land` refuse a declaration that still holds those marker lines
(`conflict-markers`). The draft's notes and evidence stay bound to what the chat wrote. **What only
this folder has official** is a promise that this draft's own landing or promotion wrote and that
the default branch's committed spec (§tools.spec-agreed/check) doesn't say as this folder does, also
where other work's change to it was merged in since. It stays the draft's own change, so its review
is still asked for, unless the draft itself put it back (a limit, §tools.spec-agreed/check); the
answer names it with why. Its base is the default branch's text as far as this branch has merged it
in, never a newer one: work that landed and was changed there since, or put back there on purpose,
proposes nothing against that. Once the default branch says it, the next refresh takes it into
`base/`. Where no default branch can be told, `base/` is current whole. A limit: a promise that
landed squashed or with its commits rewritten, that other work reworded on the default branch since,
and that is refreshed before that was merged in, is kept in the same way until the refresh after the
merge. The answer names whether the base moved, the § current's changes brought in and each conflict
(§, file and whether prose, a whole file or a record), exiting 1 when there is one. Without
`--write` it only answers; with it, it writes under the drafts lock, and the draft's old folders go
only once the new ones are whole.

## §tools.spec/inspection-safety — Refused inputs are not inspected

The core, draft, and review commands validate path configuration before traversing it. Invalid
boundaries are rejected consistently by full and changed census. Review refusal policy applies
before incumbent contents are read. Log paths receive the same ancestor-symlink checks as other
evidence. Git-backed inspection must not execute configured clean/process filters; unsupported
configurations are explicitly refused rather than weakening the read-only contract. Partial or
unreadable draft inventories remain explicitly incomplete, not an exact empty result.

## §tools.spec/context-packets — Exact context within a whole-response budget

The read-only `packet` command complements the existing complete-graph `scope` API; it does not
change that API's output or prose-only budget semantics. Its default response budget is 12,000
UTF-8 bytes, including all serialized JSON metadata, cursor data, and the terminating newline.
Supported explicit budgets are integers from 1,024 to 32,768 bytes. Every response with a supported
budget, including errors, fits it; invalid-budget errors use a small bounded response of their own.
Packet output is compact JSON, not a large human rendering or an unbounded stderr side channel.

Passages are the exact text the scope API supplies, never generated summaries. Every prose item,
whole or fragmented, includes its declared kind and any authority/evidence labels; absent labels
stay absent. These are recorded statuses, not a verdict derived by the packet. The requested
claim comes first; its parent orientation and nearby declared obligations precede distant
transitive material in a deterministic order. Oversized prose is delivered as explicit fragments
whose concatenation exactly recovers the original text, preserving Unicode and long lines. A
fragment never claims to be the whole claim. Pagination must make progress or return an explicit
budget/refusal result, never an empty-success loop or silent omission.

The packet separates prose delivery from compact inventories of unread passages, dependency
unknowns, and code locations. Detailed inventories can be paged without dumping them into every
prose response. Counts and continuation make omitted material discoverable. A readable page is
not evidence of a complete behavioral context, a complete dependency graph, or an agent having
read previous pages. Exit/status fields and the guide state those distinctions explicitly.

Continuation tokens bind the requested identity and the captured spec inputs; a changed manifest,
claim source or relevant reported input state invalidates the continuation rather than silently
mixing versions. Malformed, out-of-range and mismatched tokens are refused within the budget.
Tokens are navigation state, not authenticated reviewer identity or proof that earlier pages were
read. The actual ordered streams and serialized inventory data also participate in the fingerprint,
so changing the records or order being navigated invalidates an old token. The command stores no
sessions, cursors, or source snapshots and runs no project code.

The minor-mode guide's writing procedure lists packets beside `scope` for whole-chain machine
inspection; its reading path is contents first, then one passage (§tools.spec/mode-reading). Full graph tools remain available for deliberate
machine inspection and review. No new mandatory release gate is introduced here.

### Reading a packet

`packet '§ns/name'` starts the prose stream. `--part inventory|frontier|code|findings` starts a
detailed inventory independently, and `--part frame` the always-on frame (§tools.spec/frame); `--cursor` continues the chosen stream, and the budget may be
changed between pages. Counts name the whole streams; `remaining` and `next` describe only the
selected stream. An empty stream terminates without a cursor. `packet --help` also returns small
bounded JSON. The global help (`sova-spec --help`) is one usage line naming every command the core
runs, the reading commands (`map`, `where`, `toc`, `read`, `impact --near`, `graph`) included, and
every `--part` of `packet`. The usage errors of `check`, `census`, `scope`, `impact` without
`--near` and `foreign`, and of an unknown or missing command, end with that same line; `packet`,
`toc`, `read`, `map`, `where`, `graph` and `impact --near` keep their own small bounded refusals,
which don't carry it (`packet`'s carries no message). The existing graph commands keep their
existing formats.

Prose fragments carry exclusive UTF-8 byte ranges. Their `complete` flag means that this one item
contains the whole passage; the final piece of a previously fragmented passage is still partial.
Finish contiguous ranges through `end == total`, not by waiting for that flag to become true.
Oversized inventory records may likewise carry fragments of their exact JSON serialization;
joining and parsing them recovers the original record. No record is silently discarded to fit.

Exit 0 means the selected stream is done and the underlying scope has no warnings. Exit 1 means
that stream has more pages or scope warnings remain. Exit 2 is a refusal. A missing manifest carries
bounded `cause: manifest-not-found` so the agent can start a draft; a malformed graph does not carry
that cause. An orphaned claims tree still refuses destructive draft creation. Navigation status and
scope uncertainty remain distinct; none of these establishes semantic completeness or prior reading.
Raw manifest and claim bytes, traversal identity, safely read provenance inputs, and reported scope
states participate in cursor binding. Code contents that were not read are not
snapshotted. Refused inputs are not reopened merely to compute a fingerprint.

## §tools.spec/freshness — How stale a promise is: its own words against its own code

The spec dates each promise from Git history, one promise at a time and never one claim file at a
time: several promises share a file, so a date for the file would make an untouched neighbour read
as new as the changed one. For every promise whose record lists code, it finds the newest commit
that changed its own words — its own declaration's text, the H1's lede or the H2's passage, the
exact text `read` returns — and the newest commit that changed a file its record lists. A promise
whose own words changed at or after its code reads current. One whose code changed after its words
reads out of date, for one of two reasons: its code moved (a file its record lists changed after its
words did), or its code list was re-pointed while the sentence stayed (its record's `code` list
changed after its words did). History is walked once, each commit read once and kept by commit, so
the whole spec costs one pass, not one per promise or per claim file.

The count is one overall number over the promises the view holds, never a count per area, and the
reading ranks the out-of-date promises worst first: by how many commits changed their code or
re-pointed their list since their own words last changed, most first, then by § id. `check` prints the counts
(current, out of date, unknown) and at most ten of the worst, each with its § id, its reason and
that number of commits; `map`'s overview prints the same count and the same worst few. A promise
reads unknown, never current and never out of date, where there is no history to walk: no Git, no
commits, a commit Git can't read, or words and files no commit holds. Unknown is a reading, not a
failure: it is counted and named, never an error and never a change to a command's exit status, and
a tree without Git answers unknown at exit 0. Freshness never changes `check`'s or `map`'s exit
status either, and an out-of-date promise is a reading to report, never an error or a refusal.

The label spot of a promise's line says its reading as well: in the contents view, `read`, `where`
and `map`'s claim lines, a promise out of date reads `out of date` and one the walk couldn't date
reads `unknown`, beside the record's labels; a current promise carries no freshness mark there. The
walk reads commits only: words or files changed in the working tree and not committed are not a
date.

## §tools.spec/spec-map — `map` shows every area on one page

The read-only `map` command is an orientation view computed from the manifest and the claim files.
Without an argument it lists each namespace and, under it, each H1 area with its § id, its heading
title, its lede's first sentence (the contents view's **what**), its number of claims, its counts by
declared `authority` and `evidence` label, and how many `requires` and `embeds` edges leave it for
other areas and arrive from them. After the areas come the hubs, the ten code files the most records
list, each with that count, and the gap counts: behaviors with no `requires` key, records with no
`code`, passages with no prose sentence, and records with no interface token (as
§tools.spec/where-lookup defines one). It also counts the promises in view that read current, out of
date and unknown (§tools.spec/freshness) and names the worst few that are out of date, at most ten,
by § id, worst first, each with its reason and how many commits; and it counts the promises labelled
`verified` that have no kept check (§tools.spec/kept-check), beside the gap counts. Each claim line
carries the record's check's mark and its freshness reading in its label spot. `map <namespace>`
limits all of it to one namespace; a namespace with no area is refused. `map '§ns/name'` shows one
area: its H1, then its H2s in declaration order, each with kind, labels, code count, its declared
`requires` count (or "uninvestigated" when it has no `requires` key) and how many claims require or
embed it, with its agreement when it has one, as "agreed (decision) <at> by <by>", and whether it is
built; then every `requires` or `embeds` edge that crosses the area's boundary, out and in, by § id
with its kind; then the interface tokens it defines, those in one of its claims' heading or first
sentence, with how many claims elsewhere use each. An H2 given to `map` shows its area, with a note
saying so. Every view counts its claims whose record carries `agreed` and that are not built, built
meaning a `code` list plus the `evidence` label `reviewed` or `verified` (the draft tool's rule),
with the earliest and latest `agreed.at` among them as dates, never as ages, and how many claims
carry `agreed` in all. `agreed` records who made the decision and when, never that anyone read the
current words. A claim with differences open on its record says how many
(§tools.spec-agreed/open-findings), and any `agreed` stamp on it is then shown as older than the
text, never as simply agreeing with its current words; no wording does that. Every view counts the
claims with one open; with none in view it says nothing of it. When no record in view carries
`agreed`, the map says so and the JSON has no count, so an absent count never reads as zero.

Each area whose record carries `notOwned` (§tools.spec/record-fields) shows, under its what line, a
"doesn't own" line: each owner, in record order, or "nothing declared" for `[]`. The overview's text names
each owner by its § id alone, and its JSON leaves the owners out, keeping the count and a note
(`not-owned-per-area`) that points at `map '<area §id>'`, so the whole map keeps fitting one page in
either form; the one-area view gives each owner's § id and heading title. Every view counts the areas in
view that carry the field, as "doesn't own: written for <k> of <n> area(s)"; when at least one does,
each area without it shows "doesn't own: (not written)", so a missing line never reads as owning
everything. When no area in view carries it, that line says so instead, no area shows a "doesn't
own" line, and the JSON has no count.

The JSON keeps each overview line short so the whole map fits one page with room to spare: a label
count is one flat object of label value to count (the authority and evidence values never share a
name), with `unlabelled` only when some claim has neither label; an area line carries no namespace
(its id names it; `counts.namespaces` keeps each namespace's totals), and its `whatSource` only when
the what is not prose.

`map`, `where` and `impact --near` are bounded and stateless like the contents view: compact JSON
with `--json` and readable text without, explicit budgets from 1,024 to 32,768 bytes (`map` defaults
to 32,768 so the whole map usually fits one call, the others to 12,000), lines that do not fit left
for a continuation cursor bound to every computed line, so a spec change makes it stale, exit 0 when
done, 1 when more remains or an unknown is named, and 2 for a refusal (usage, unknown id or
namespace, untrusted graph, a bad or stale cursor, a budget too small for one line) as small JSON.
The command may follow its flags. They store nothing and run no project code.

## §tools.spec/where-lookup — `where` finds the claims for a file or a name

The read-only `where <path|token>` command answers "which promises cover this?". A path is a file a
record's `code` lists or that exists under the project root; anything else is a token, and `--token`
forces that reading. Several unquoted words are read together, as one token, exactly as the same
words quoted. A path-shaped argument that is neither is searched as a token, and both the
text and the JSON form say that no such file exists under the root and no record lists it (JSON:
`file.state` `absent` and a `note`), exit 1. For a path it lists every claim whose `code` names the file, ranked by the interface tokens in
the claim's own passage that also occur in the file, each shown with the tokens it shares. An
interface token is a backticked span, outside fenced code and HTML comments, of at least three
characters with a letter, that looks like a name the code uses: it contains `/`, `.`, `_`, `:`, `#`,
`-`, `$`, `=` or a bracket, or has a capital after its first letter, or is upper case; plain words
are not tokens. It occurs in a file when it appears there with no letter, digit, `_` or `$` on
either side. A token counts for more the fewer records use it (its score is the log of the record
count over the records using it), and a claim's score is the sum over the tokens it shares. A split
topic (§tools.spec/split-topics) is one claim here, under its own §: it is listed once when it or any
of its parts names the file, its interface tokens are its own and its parts' together, each once, and
a topic with its parts counts as one record, in the weights and in `counts.claims` alike. Its row says
how many of its parts list the file (JSON `parts`: `listing` and `of`, with `topic: false` when only
its parts list it; text: "n of its m parts list it too", "none of its m parts lists it" or "listed by
n of its m parts" after its score). Unmapped candidates are grouped the same way. Claims
sharing no token follow the ranked ones in id order, with their `code` list as the only link. The
first ten are shown; how many more there are and the `--all` flag that lists every one, none
dropped, are named in the text and in the JSON form alike (`notShown`, `hint`), and a cut list exits
1, never a complete answer (ranked topic rows aside, §tools.spec/where-topic). A file no record lists is reported as listed by no claim, exit
1, with up to ten claims whose interface tokens occur in it under a heading that calls them unmapped
candidates, a name match and not a mapping, and never as an empty success. The file is read only
through the core's own refusal rules (inside the root, no symlink on its path, a regular file), and
only the one file asked about; a file it cannot read is reported as not read, with why, exit 1, and
its claims are still listed, unranked. For a token it lists the claims whose backticked spans equal
it or contain it as a whole name: first those that use it in their heading or first sentence, as
defining it, then the rest, as mentioning it. A split topic is one row under its own §, its spans the
topic's and its parts' together, each once. Each part's own heading and first sentence count as the
topic's, by the rule an unsplit claim follows: the topic defines the name when its own heading or first
sentence, or any part's heading or first sentence, holds it, and mentions it when it holds the name
only elsewhere in their text. The row names the part that holds it, one that defines it first,
else the first in its summary's order (JSON `part`: its `id`, `title` and, when it has any, `labels`,
shaped as a row's; text: an `in part: §P — <title>` line). Then it ranks the claims by the token's words as a
topic (§tools.spec/where-topic, which also says how the two kinds share the ten shown); neither
finding a claim is exit 1.

## §tools.spec/where-topic — `where` also ranks claims by the words of a topic

When `where` reads its argument as a token rather than a file, it also searches it as a topic, so a
claim is found by the words a person would use for it, not only by a backticked name: `where summary
tree` finds the claim titled "The summary tree and the view". Several unquoted words are one query,
the same as those words quoted; a single argument that is a file keeps the path reading, and a file
read as a path is never searched as a topic. The query and every claim and area passage are cut into words the same
way: lower case, a path-shaped name kept whole, other words split at hyphens (`read-only` is `read`
and `only`), short words and common English words dropped, and a plain suffix stripped from the
rest, so `trees` finds `tree`. Each claim and area is scored by field-weighted BM25 over its
heading, its first sentence, its backticked names, its prose and, for a claim inside an area, that
area's heading. A query word counts more the fewer passages use it, more the more often a field
holds it (with diminishing returns), more in a short field than a long one, and most in the heading.

It also scores the words of a promise's decisions (§tools.spec/decision-entries) and named tests
(§tools.spec/named-tests), including its parts'. Names from the record and check data count once
each, even when a name appears only in the check data. A statement, ask, chosen option, rule, reason,
recommendation or rationale can find the promise even when absent from its prose. These matches
count more in current choices than in test names and least in replaced choices, without a penalty
for field length. The search does not use attribution as a topic, run tests or treat a hit as a name
or code mapping. When a record supplies a matched word missing from the text, a short explanation
(JSON `because`) identifies a matching choice or test. A decision match gives its basis and who
chose when known. The text says when a choice reason wasn't recorded, never substituting the
recommendation's rationale. A replaced choice is marked as replaced, never passed off as today's
rule. When a current choice or test matches but only an earlier choice accounts for other matched
terms, the explanation also names a replaced choice with those terms (`because.replaced`). If only
an obsolete choice matched, its replacement chain's standing choice comes first, with the old match
identified separately. The current choice is not credited with words only the old one contained.

A split topic (§tools.spec/split-topics) is one passage under
the topic's §, scored on one text rebuilt as the claim read before the cut: the topic's own text without its summary
lines (and without the blank lines that leaves at its end), then each part's text without its heading
line, in the summary's order; a part that opens with a table's header row and rule line drops those
two lines when the text before it already holds them, since the cut repeats them so the part's table
stands alone. Its heading and area heading are the topic's; its first sentence and its backticked
names are taken from that text by the rules for any claim, so a part's heading or a summary line adds
no word and no name. A part is never a passage of its own: how many passages use a word, and their
average lengths, are counted over topics, so cutting a claim into parts adds no passage to those
counts, and a spec with nothing split ranks exactly as it would without split topics. A row scoring below a fixed fraction of the best one is dropped,
unless its heading holds every query word; equal scores go by id. The ranking is computed from the
claim files and their records on each call, in the core alone: no index is stored, nothing is fetched or run, and the
same spec and query give the same rows.

Topic matches are rows of their own kind, `topic`, under their own heading, which calls them ranked
word matches, neither name matches nor mappings; each shows its score and the query words it matched
(JSON: `score`, `matched`). A split topic's row also names its best part: the part whose own text, its
heading included, scored alone under the same counts, scores highest for the query (JSON `part`: its `id`, `title` and,
when it has any, `labels`, shaped as a row's;
text: a `best part: §P — <title>` line under its matched words), and none when no part holds a query
word. `counts.topic` counts them, beside the name counts; the JSON form adds a
`topicNotice` saying a topic row is a word match to read, never proof of what the claim covers, while
its `notice` speaks for name matches only. A claim listed as defining or mentioning the name is not
repeated as a topic row; a split topic named through one of its parts is listed under the topic's §,
so a topic is never listed twice. Name rows come first, then topic rows; the name rows shown without `--all`
are the same ten as without topic search, and topic rows fill only the places of the ten that name
rows leave free; `notShown` and the hint count the rows of both kinds left out. The answer exits 0 when either kind found a claim, so a
topic-only hit is a success; it exits 1 when neither found one, when a name row was left out of the
ten, or when the argument is path-shaped and no such file exists. Topic rows left out of the ten are
counted and named, but as the ranking's tail they don't make the answer incomplete.

## §tools.spec/near-impact — `impact --near` lists what a change could reach, one hop at a time

`impact '§id' --near` is a narrowed impact view; `impact` without the flag keeps its output and
contract. It works on the seed's family: an H1 with its H2s, or an H2 alone together with the
claims that require or embed its parent H1, which bring it with them (marked as reached through the
parent).
It lists, in this order: the **consumers**, the claims outside the family whose `requires` or
`embeds` names a family member, one hop only, each with title, kind, labels, size, what, the family
members it requires or embeds with the edge's kind, and the why of the first of those its text
explains, as a contents line gives it; the sections whose `members` name a family member; the notes
whose `about` names a family member (or, for an H2 seed, its parent H1, marked as reached through
it), by id with the claim each serves; the **frontier**, the behaviors with no `requires` key that
belong to the family or whose text names a family member; the **next hop**, the claims that require
or embed a consumer, by id only; the claims whose text names a family member and that are not on
the frontier, by id only, so no claim is listed twice; and the
**code neighbours**, one line per file the family lists that other records list too, fewest other
records first, with up to twelve of their ids and the count of the rest, named with `where` for the
whole list. A claim's text names a § in its prose, masked as in the contents view, or in its heading
after its own id. Behaviors with no `requires` key outside the frontier are counted on one line that
names plain `impact` as the command that lists them, so none reads as checked. Every group's count
is on each page.

## §tools.spec/graph-payload — `graph --json` is the one computed graph every view reads

The read-only `graph --json` command prints the spec graph as one deterministic payload, for
machine consumers such as a static page: a node per declared claim, in id order (id, kind, level,
namespace, area, title, what and its source, declared labels, passage bytes and, for an H1 with
H2s, the whole file's bytes, file and lines, the declared `requires` count or null when the key is
absent, the number of `code` paths, `core: true` when the record sets it, and the record's
`agreed` (who made the decision and when) when it has one), then the edges, each with its kind:
`requires`, `embeds` (a claim to a surface drawn inside it), `member`, `contains` (an H1 to each of
its H2s), `about` (a note to the claim it serves), `mentions` (a claim's text naming another §, as
§tools.spec/near-impact reads it) and `code` (a claim to a file it lists); an edge to an id with no
record or span is marked dangling. It is computed on each call from the manifest and the claim files
and never written into the spec. It is paged under a whole-response budget, 32,768 bytes by default
and 1,024 to 32,768 when given, with the nodes, then the edges, cut at item boundaries, the counts
per kind on every page, and a stateless cursor bound to the whole payload; concatenating every page's
`nodes` and `edges` in order rebuilds the same payload whatever the budget. Without `--json` it
prints only the counts.

## §tools.spec/contents-view — `toc` shows one hop of neighbours before anything is read

The read-only `toc '§id' --dir out|in|down|up|mentions` command is a contents view: it lists the
claims one hop from the requested one in a single direction, so the reader picks what to open
instead of receiving a whole dependency chain. `out` lists the claim's declared `requires`, then, in
a group of their own, the claims its prose names without requiring them; `in` lists the claims whose
`requires` name it, and for an H2, in a group of their own headed "required through its H1", the
claims that require its H1, since requiring an H1 brings all of its H2s; `down` lists an H1's H2
children, or a section's members, in declaration order, and for an H1, in a group of their own
headed "notes about its H2s", the notes whose `about` names one of those H2s, one hop only (never
what a note names in turn, and on no other direction), each note once, ordered by the first, in declaration
order, of the H2s it serves and then by id, a note that is itself one of the H2s left out, its why
found as for any note linked by `about`, the H2 it serves standing for the requested claim and,
failing that, the H1; `up` gives the parent of an H2; `mentions`
lists the claims whose prose names it. Records carrying the optional `embeds` and `about` fields
add groups of their own to `out` and `in` (§tools.spec/record-fields); `in` lists both the claims
that embed it, or for an H2 its H1, and the notes about it or its H1, so a claim drawn inside another
or served by a note never reads as one nothing points at. It never follows a second hop and never
prints a neighbour's passage. On an H1 with H2s, `out` also says how many of its H2s require or embed
claims outside it and how many distinct claims those are, pointing at `toc` on each H2 and at `map` on
the area, so an H1 whose own record requires nothing never reads as an area that needs nothing. When
none does, it says "none of its N H2s requires or embeds a claim outside it"; either way it counts the
H2s that are behaviors with no `requires` key, whose dependencies are unknown, not none, and counts
them among the unknowns, so an area whose H2s were never investigated never reads as needing nothing.

The output starts with the requested claim itself: its id, title, kind, labels, size, the number of
code files its record lists (which `read` names), and its own "what"; for an area's H1 whose record
carries `notOwned`, then its "doesn't own" line, as `read` shows it, on every direction. Every
line's label spot also carries the record's kept check and, when it reads out of date or unknown,
its freshness reading (§tools.spec/kept-check, §tools.spec/freshness). Then each neighbour gets one
line, grouped under a heading per kind of link and ordered by id (`down` keeps declaration order,
and notes about an H2 come before the notes about its H1): the § id and its heading title; **what**;
for `out`, `in` and `mentions`, **why**; and **size** in UTF-8 bytes, which is what reading it alone
costs, and for an H1 its lede's bytes and its whole file's bytes. **What** is the passage's first
prose sentence after its heading, verbatim with whitespace collapsed: fenced code, HTML comments,
tables, thematic breaks and headings are skipped, list markers are dropped, a sentence ends at `.`,
`?`, `!` or `:` followed by a space (never inside a code span or an open quote, nor at a closing
quote the sentence runs on past in lowercase, and a `:` never inside open parentheses or brackets)
and runs on until it has 20 characters, not counting the list marker, and anything past 200
characters is cut with `…`. A blockquote is used only when the passage has no other prose; a passage
with none says "no prose sentence", with its code's size when it has code, and never quotes code.
**Why** is the first visible-prose sentence of the linking claim's text that names the other one
(the requested claim's for `out`, the neighbour's for `in` and `mentions`, naming the H1 for a line
reached through it; for a note linked by its `about` field, the note's text naming the claim it
serves, and failing that the requested claim's text naming the note), led by the short run-in label
that directly precedes it in the same paragraph or list item when there is one (at most three plain
words, no code or brackets, ending in a colon, such as "Not here:"), its emphasis kept as written.
The label is always shown whole; the sentence is cut to fit what is left of 240 characters, around
its own mention of the link, at word boundaries, with `…` where it is cut; failing that, an HTML
comment naming it, labelled as a comment; failing that, for a note linked by its `about` field,
"about §x (declared on the note)", since the field itself is the written reason; failing that,
exactly "not mentioned in this claim's text". The JSON says which (`whatSource`, and `whySource`
`prose`, `comment`, `declared` or `none`). A line, and the requested claim, whose record carries
`agreed` shows who made the decision and when, never that they read its current words, and whether
it is built (it maps `code` and its `evidence` is `reviewed` or `verified`), as "agreed (decision)
<at> by <by>, not built" or ", built", the wording `map` uses, so an agreed promise not yet built
never reads like a built one. A line whose record has differences open says how many
(§tools.spec-agreed/open-findings), and the stamp is then shown as older than the text, never as
simply agreeing with its current words; no wording does that. The decision references in JSON, here
and in `where`, identify current choices only, newest first, by id, basis and time. They count
replaced entries separately from current entries left out for space; the references carry no answer
or identity (§tools.spec/single-read).

Mentions are found in prose only: text inside fenced code, HTML comments and double-backtick spans
is masked; single backticks are not, and `§a.b` reads as `§a/b`. A claim never counts as mentioning
itself.

A contents line is never the passage, so the footer says what this one response delivered (no
passage), how many lines it listed and how many it left for a continuation, and the count of lines
each other direction would list, so a direction not asked never reads as empty. It names the
unknowns: a behavior with no `requires` key reads "dependencies uninvestigated", never as zero
requirements; for `in`, the count of behaviors with no `requires` key that could also require it; and
a declared edge to an id with no record or span, which is listed as unknown, never dropped. It says
nothing about earlier calls. The response is bounded like a packet: the default whole-response
budget is 12,000 UTF-8 bytes, and explicit budgets are integers from 1,024 to 32,768. Lines that do
not fit are left for a stateless continuation cursor, bound to the request and every computed line so
that a spec change altering them makes it stale, and counted, never silently dropped. `--json` prints compact JSON; without it the same lines print as readable
text under the same budget. Exit 0 means done with no unknowns, 1 that more lines remain or an
unknown is named, and 2 a refusal (usage, unknown id, untrusted graph, a bad or stale cursor, or a
budget too small for one line), always as small JSON within the budget. Nothing is stored, no
project code is run, and the `packet` and `scope` outputs are unchanged.

## §tools.spec/single-read — `read` returns one passage at its own size

The read-only `read '§id'` command returns exactly one declared passage and nothing it requires,
contains or mentions, except the surfaces its record `embeds`: those are drawn inside it, so each
follows as further passages, whole (lede and every H2), in the same stream, and so does each surface
those embed in turn; and its first page carries the always-on frame outside the budget
(§tools.spec/frame). For an H1 that passage is its lede, the text before its first H2; `--whole`
returns the lede and then every H2 of the file in declaration order, each as its own passage. The
text is byte-for-byte the passage the `scope` API supplies, with its id, kind, title, file, lines,
any declared labels and any `agreed` record (shown as in the contents view, including as older than
the text while a difference is open on it), how many differences are open on it, and the code files
its record lists: the first 12 paths, each marked when it is missing or refused, then how many more
there are, so a builder learns which files keep the promise without the whole closure's code list.
An area's H1 whose record carries `notOwned` (§tools.spec/record-fields) also shows, on the
passage's first fragment, a "doesn't own" line: each owner's heading title and § id, in record
order, or "nothing declared" for `[]`; an H2 never shows its area's. In the JSON form a split
topic's passage (§tools.spec/split-topics) also names its parts (`parts`: each one's `id`, heading
`title` and, when it has any, `labels`, in its summary's order); the text form is unchanged. A
passage larger than the budget arrives as exact UTF-8 fragments, as packet prose does, whose
concatenation recovers it.

With the rule, `read` gives current decisions by default, newest first: those no later entry on the
same promise supersedes. Each choice's reason and source stay separate from the recommendation
and its rationale (§tools.spec/decision-entries), even on acceptance. The default counts replaced
entries separately (`decisionsReplaced`) and points to `read '§id' --history` for the chain. That
read derives `replacedBy` from `supersedes`, never writing it back. History is distinct from
`--whole`: it applies only to the requested promise, not its children or embedded promises.

A short history comes with the passage in record order. A long one follows the passages, newest
pages first, entries on each page in record order. The cursor continues to earlier pages. A single
decision too large for a page is identified with its size in bytes (`tooLong`) and the read goes
on. Both views disclose omissions (`decisionsOmitted`); neither silently clips an entry or makes
a passage that would otherwise fit break into fragments just to carry more decisions.

After the passage, a footer names the § it declares through `requires` and the § its prose names
(masked as in the contents view) that this read does not deliver on any of its pages, so a link
left unopened is still named; for an H1 read as its lede it also gives the number of H2s left out and the whole file's
size, with the flag that reads it. The default budget is 32,768 bytes, so any single passage of
ordinary size arrives in one call; explicit budgets are 1,024 to 32,768. The cursor and
stored-nothing rules are the contents view's, with compact JSON with `--json` and readable text
without; exit 0 when the stream is done, 1 when more remains, 2 on a refusal such as an unknown id
or an untrusted graph.

## §tools.spec/record-fields — Optional `embeds`, `core`, `about` and `notOwned` record fields

A record may carry four optional fields, each project flagging its own records; none is a
new kind, label value or top-level key, so a core that predates them reads the same manifest and
ignores them. `embeds: [§id]` names surfaces drawn inside this claim, which a reader of it needs
whole. `core: true` marks a claim, typically an H2, as part of the always-on frame (see
§tools.spec/frame). `notOwned: [§id]` on an area (an H1) names the claims, elsewhere, that own what a
reader might expect the area to own, so `map`, `read` and `toc` of the area say where its edge is
(§tools.spec/spec-map, §tools.spec/single-read, §tools.spec/contents-view) by each owner's own heading, and the manifest stays relations only; `[]` says it was looked at and
nothing needs saying. It is not a dependency: no view follows it as an edge.
`about: [§id]` on a note names the surface or behavior the note serves, so the
note is written once and its target's record is never edited to link it.

An `embeds` edge is a dependency like `requires`: `scope` and `packet` follow it with the reason
`embeds`, reverse `impact` walks it back to the embedding claim, and the contents view lists it under
`out` in an "embeds" group of its own and under `in` as "embedded by". `read` of a claim also
delivers each surface it embeds, whole (see §tools.spec/single-read).

An `about` note shows in the contents view under `out` for its target, in an "about" group, and also
for each H2 of a target H1, marked as reached through that H1; it shows the same way under `in`, as a
note about the claim or about its H1; and under `down` for the H1 of an H2 it serves
(§tools.spec/contents-view). Its why is found as §tools.spec/contents-view says; when neither prose
nor a comment names the link, it is the declared field itself ("about §x (declared on the note)"),
never "not mentioned". `read` names the notes about the
passage it delivers, and `packet` adds to its prose, after the closure, the notes about any claim
the packet delivers (the requested claim, its H1, the surfaces it embeds and every other claim its
closure reaches), each once, in note id order, with the reason `about` naming each delivered claim
it serves. On a spec whose records carry none of these
fields, every existing output is unchanged except packet's help text, its new `frame` part, and the
map's one line saying no area in view carries `notOwned`.

`check` validates them. A value of the wrong shape is a record error, like a malformed `requires`:
`embeds`, `about` or `notOwned` not an array of § ids, or `core` not a boolean. A misuse is a
warning naming the record, so one misplaced field never makes the whole graph untrusted: `about` on a
record that is not a note, `notOwned` on a record that is not an H1 (`not-owned-not-area`), a target
or owner with no record, an `embeds` target that is not a surface, an `about` target that is a note
or section, and an owner inside the area that names it (`not-owned-inside`).

**`openFindings`** is a fifth optional field, on any promise or area heading: the identities of the
differences still open on it (§tools.spec-agreed/open-findings), sorted, each `find_` and a UUID,
and nothing else. Only Sova writes it. It is a fact about the promise, not a relation: no view
follows it, and a core that predates it ignores it. `check` refuses a value of another shape or an
identity listed twice, and reads a list in any order. An absent field and an empty list both say
that nothing is open.

## §tools.spec/frame — The always-on frame is its own stream, at most 12,000 bytes

The frame is the passages of every record flagged `core: true`, in file and line order, each the
exact text `scope` supplies (an H1 gives its lede only, never its H2s). It is never mixed into what a
reader asked for, and the page budget of the requested claim is spent on that claim alone.
`packet '§id' --part frame` pages it as a stream of its own, and `read --frame`, with no § id, reads
it under read's budget and cursor rules. So that it arrives unasked, the first page of `read '§id'`
also carries the whole frame as items of their own, outside that page's budget, leaving out any
passage this read delivers, which arrives in the read's own stream instead; continuation pages
never carry it, and `--no-frame` drops it for a reader that already has it.

Whenever the spec flags at least one core record, every `packet`, `toc` and `read` page (refusals
aside) names the frame with its passage count, its byte count (the sum of its passages' UTF-8 bytes)
and the cap, packet's counts include the `frame` stream, and the readable text of `toc` and `read`
says how to read it, so the frame is always named even when it is not delivered. A
spec with no core record prints nothing about a frame, and its outputs are unchanged, except that
`read --frame`, which asks for the frame itself, says it is empty ("frame: no core records in this
spec (empty)", and `frame: {passages: 0, empty: true}` in its JSON) with exit 0, so an empty frame
never reads as one that went unread.

The cap is 12,000 decimal bytes. A frame over it is still delivered whole, never cut: the summary
marks it over the cap, and `check` and `packet` report a `frame-over-cap` warning with its size, so
the project moves a record out of the frame or accepts the cost in plain view.
