# §chat/alignment — Alignments
> Part of the Sova design spec · [overview](../design/overview.md)

While the **align** minor mode is on (§chat/mode-menu), the agent agrees with the user on what to
build before building it, and records each agreement as an **alignment**: a structured document it
keeps with one tool, `align`, from Sova's modes (`pi-config/extensions/mode/align-tool.ts`). A
session can hold several alignments at once, one per concern. The user never edits one: they answer
in chat, and the agent records the answer. Sova shows each alignment as a card in the transcript, in
the composer's waiting badge, and a count on the session's row, for sessions Sova holds and sessions
it only watches; a pi terminal has no align (§chat.alignment/tui). In a chat Sova holds, the card
can also tick recommendations to take, pick an option as a question's answer, and go with all of the
recommendations (§chat.alignment/card).
Those only compose an ordinary message for the agent to record, exactly as if it were typed. How readily an alignment opens (Eagerness), how the agent writes
alignments (its writing style) and whether it draws on the card (Visuals) are set in Settings →
Alignment (§chat.alignment/settings-file, §chat.alignment/eagerness, §chat.alignment/style,
§chat.alignment/visuals). An alignment being implemented also reaches each worker its chat starts,
handed over in the worker's own prompt (§chat.alignment/worker-handoff).

With the **spec** minor mode on too, an alignment's answered questions can become the project's
own promises: a question may name the § its decision belongs to, and the agent writes the decision
into a spec draft on that promise's record, beside `agreed` (§chat.alignment/decision,
§tools.spec/align-agree). Align does not depend on spec. With spec off, or the project holding no
spec, a decision stays in its alignment and session, and nothing is written to a spec. With align
off, spec alone records a decision in its draft, with the question's ask and chosen option when it
has them, and no alignment or card is made for it. With both on, the alignment's answer and its
basis are used once: no question is asked twice and no decision is recorded twice.

## §chat.alignment/document — What an alignment holds

An alignment has an id `al_N` (the next number on the branch), a title, a one-line **summary** of
the concern, findings, approach steps, rejected alternatives (each with why), and questions. Items
have ids that are never reused within the document: findings `fN`, approach steps `aN`, rejected
alternatives `xN`, questions `qN`. A question has a topic, the ask, optional context, optional
options (each a label and its trade-off: one plain line saying what happens if the user picks it —
what they will see, what it costs and what it buys; the tool's field asks the agent for exactly that),
a **recommendation** (the choice and why), and, once
answered, a **decision** (§chat.alignment/decision): its text and, recorded with it, the question's
ask and chosen option, its basis, who decided and who recorded it (including the model when known),
when, the recommendation and its author and rationale apart from any reason for the choice and its
source, and what it supersedes. A question can also be dropped, with why, and reopened.

An alignment can also hold **technical notes** (`tN`, never reused like the other ids): the files,
code and technical detail a plan written for a reader who doesn't read code leaves out of its other
fields (§chat.alignment/style). A document records the **writing style** in effect at its latest
change (`style`: `default` for Technical, `simplified` or `pm`); a document from before Technical
was recorded has none, and reads as no style. In a session started with Visuals on
(§chat.alignment/visuals), a question can carry a **visual** `{kind, source}` — a `vis` drawing's
kind and its source, the same text a `vis` fence would hold — and the document one of its own; at
most 3 per alignment. A question can also **link** to the items it rests on: `basedOn`, the
findings (`fN`) it is based on, and `shapes`, the approach steps (`aN`) its answer shapes, each id
naming an item of the same document, none twice. A document without technical notes, a style,
visuals or links reads exactly as before: each field is absent until something sets it.

**A recommendation is one of the options.** When a question has options, its recommendation's choice
is one option's label, word for word. A question's labels are distinct: two that differ only by case
or bold markers count as the same, since the card reads them as one option, and a label that is only
formatting (empty once its bold markers are removed) is refused. A question has at most 4 options. A
question with no options keeps a recommendation in the agent's own words. The tool refuses a call
that would break this (§chat.alignment/tool). An alignment recorded before this rule is never
rewritten: it reads and takes every answer as before, and only a change to such a question's options
or recommendation has to bring that question within the whole rule, so a new recommendation alone is
refused while the question still has more than 4 options.

**Options are lettered** a, b, c… in their order, wherever they are listed, so the user can answer
a question by its number and an option's letter ("3a": q3's option a). When read, a recommendation
**names an option** when its choice equals the option's label (trimmed, case-insensitive, bold markers
ignored), or starts with it followed by a non-word character, the longest such label winning; it
then reads by that letter and label ("b — Parquet"), otherwise by its choice as written, which is left
only to a question without options and to an alignment recorded before the rule above. The
extension and Sova's card apply the same rule.

**Status is derived from the data**, never typed: `dropped` or `done` when the document was dropped
or marked done; `implementing` when it was marked so; otherwise `aligning` while any question is
open or it has no questions yet, and `confirmed` once every question is decided or dropped. Only
the transitions no data can show are explicit: implementing, done, dropped, and back to open.
Done and dropped are terminal; everything else is **open**, and counts in the composer's badge and the
session's count unless it is a card of differences (below).

**A card of differences** (§tools.spec-agreed/differences-card) is an alignment marked, when it is
made, with the draft and the piece of work it is about (§tools/spec-agreed). The mark stays through
every later change, and can't be added or taken off afterwards. A piece of work has one such card,
held by one chat at a time: a second is refused, naming the first. Making one titled "{n} places
where this work differs from what you agreed" without the mark is refused, and so is a marked one
with a question that names no promise, or not the recorded difference it asks about, or whose
options don't each say whether they accept or change; the refusal says what is missing. It is
optional, so it looks calm (§chat.alignment/card) and never counts as waiting for the user
(§chat.alignment/session-mark). An answer on it says whether it accepts what was built or asks for a
change. Beside one that asks for a change it can hold who has the change now, and when it went back
to be made. That it was fixed, and what the new review found, are the fixer's and the reviewer's own
records and never typed here (§tools.spec-agreed/reports, §tools.spec-agreed/review-record). Who has
it belongs to that one answer: reopening the question starts a new round, and the earlier answer
keeps it in the question's history. Each step of an answer, given, released, replaced or dropped,
goes into the work's own record (§tools.spec-agreed/review-record), which alone says what was
answered and which answers the user released to be acted on (§chat.alignment/worker-handoff). The
card saves no list of those, and going back in the chat changes nothing of it. In everything else it
is an alignment like any other, and a document without the mark reads as before.

## §chat.alignment/decision — A decision's statement, basis, who and history

A decided question carries a **decision** with an id of its own, durable across revisions and
exports and never shared with another decision of the project or its spec. Alongside its text the
decision keeps the question's **ask** and the **chosen option** when it answered one, so a later
reader sees what was decided and what it answered. Its **basis** is `stated` (the user said it),
`accepted-recommendation` (the user took the question's recommendation), `delegated` (the user
explicitly left the choice to the agent), `automatic` (a recorded rule made it, and the rule's text
is kept with it), or `unknown`. The basis is recorded by the
call, never inferred from the words, from silence or from a missing field, and a decision whose
basis was not recorded reads `unknown`. **Who decided** (`by`) and **who recorded it**
(`recordedBy`) are kept apart: `recordedBy` is the tool's caller, and `by` is kept only when the
call gives the person, never guessed from the session, the git author or the chat's user. The
decision keeps its `at` time and, when it replaces an earlier decision, that decision's id in
`supersedes`. Its `target` is the § its question names
(`spec`), or absent when the question names none. No decision holds a quote, a transcript, a
session or entry id, or a rationale nobody supplied.

The answer keeps the project-safe `recommendation` as it stood when answered, with `rationale`
only for why it was recommended and `recommendedBy` for its author when known. Those stay with
that recommendation, even when declined, accepted or later edited. A `reason` is only why the
actual choice was made, including a delegated choice. Its optional `reasonBy` says who supplied
that reason, never inferred from `by`. Accepting does not turn a recommendation's rationale into
a reason for the choice, nor does matching it prove acceptance.

The model is known only from the response that made that live call, not a requested model,
settings or an earlier response. When known, the model that made or revised the recommendation
is kept with it, the
model recording the answer as `recordedByModel`, and the model choosing on delegation as
`decidedByModel`, without `by`. One need not be the other. A model recording an answer is not
credited for a recommendation merely because it recorded or imported it. Missing facts stay absent.

A question is decided again only after `reopen`; the new decision names the earlier one in
`supersedes` and the earlier one stays in the alignment's history, so nothing is silently
replaced. An alignment from before these fields reads exactly as before: a decision's `user` or
`accepted-recommendation` is its basis, it has no target, and nothing is backfilled. The spec takes
only the project-safe decision, its ask and chosen option, basis, people and roles, time,
recommendation and its rationale, supplied choice reason and supersession (§tools.spec/decision-entries);
it never takes the alignment's quote, transcript or local ids.

## §chat.alignment/tool — The `align` tool

The tool is in the agent's loadout only while the align minor mode is on; turning align off removes
it. One call applies a batch of operations to one document, **atomically**: every op is checked
first, and one bad op (an unknown id, a missing field, a field the op doesn't take) fails the whole
call with a reason and changes nothing. With more than one open alignment, a call must name its
document.

The tool has one form, the compact one every main chat Sova hosts gets (§chat.alignment/slim-tools; a worker never
has the align tool): its schema is one flat op object, and the tool's own per-op check is the gate, refusing a
missing or foreign field by name. The schema with one branch per op that chats once got is retired. The ops (with the `adversarial-review` flag on,
also `review` and `close_blocker`, and their refusals of implementing and done,
§chat.alignment-review/op):

- **create**
  `{title, summary, findings?, approach?, rejected?, technical?, questions?, differences?}` — a new
  document, `al_N`. `differences` names the draft a card of differences is about, and each question
  on it takes `finding`, the difference it asks about; each of its options says its `outcome`,
  accept or change, at least one of each; when it is needed and when it is refused is
  §chat.alignment/document's. Every question needs a topic, an ask and a recommendation, and may
  carry its links `basedOn?` and `shapes?`, and the promise it decides `spec?`
  (§chat.alignment/document). In a session started with Visuals on, create also takes the document's
  `visual?` and each question a `visual?` (`{kind, source}`, §chat.alignment/visuals); without it
  neither field is in the schema or accepted.
- **import** `{path}` — a new document read from a JSON file (the create fields, `technical`
  included, and in a session started with Visuals on also the document's and each question's
  `visual?`, exactly as create takes them; without Visuals a `visual` in the file is refused as an
  unknown key; nothing else), at
  an **absolute** path (`~/` counts; a relative path is refused), so a planning worker can write the
  alignment and the agent imports it without retyping. The file's shape is described on the `path`
  field. Only a regular file up to 256 KB is read (a pipe, a device or a directory is refused before
  any read, so the server never blocks on one). The file is validated strictly: malformed JSON
  (named by position only, never quoting the file), an unknown key or a wrong type is refused with
  the path of the bad field. In a **remote session** (tools on a target) the file would be on the
  target, so `import` is refused with a reason, and the agent uses `create` with the file's fields.
  create or import comes first in its call, once.
- **add** `{findings?, approach?, rejected?, technical?, questions?}` (at least one); **edit**
  `{id, text}` replaces a finding's, step's or technical note's whole text; **edit_question**
  `{q, topic?, ask?, context?, options?, recommendation?, basedOn?, shapes?, spec?, finding?}` (at
  least one; `context: ""`, `options: []`, `basedOn: []`, `shapes: []` and `spec: ""` remove them,
  and a list given replaces the old one; on a card of differences, an add or an edit_question that
  would leave a question still on the card without a promise, or one it writes without the
  difference it asks about or those options, is refused; with Visuals on also `visual`, `null`
  removing it); **edit_rejected** `{id, option?, why?}`; **edit_doc** `{title?, summary?}` (with
  Visuals on also `visual`, `null` removing it); **remove** `{ids}` (findings, steps, rejected
  alternatives and technical notes; a question is dropped instead, so its id keeps its meaning). A
  fourth visual, counting the questions' and the document's, is refused.
- **Links are checked once the call's ops have run**, so a create, or an add, may link a question to
  the findings and steps it adds in the same call (in a create or an import's file, `f1` is the first
  finding listed and `a1` the first step). A link of the wrong kind, or one naming no finding or step
  of the document, refuses the call with the question, the id and the ids it has. Removing a finding
  or a step drops it from every question's links, and the answer says which questions lost which
  ids.
- **Options and recommendations are checked once the call's ops have run** too, against the rule in
  §chat.alignment/document, whether the question came by create, import, add or edit_question: so
  one call may relabel an option and change the recommendation with it, and one that changes only
  one of them so they no longer fit is refused. A question the call has already written, or whose
  options or recommendation it has already set, is also checked as it stands when a later op of the
  call records a decision on it, so a still later op can't mend what that decision rests on. Only
  the questions the call wrote, or whose options or recommendation it set, are checked; any other
  question, an older one that breaks the rule included, never refuses a call, and can still be
  accepted, decided and edited in its other fields. A near match (a shortened label, a bare letter,
  a label followed by more words) is refused, never guessed at. As with every refusal nothing is
  recorded. The one refusal lists every question at fault: its number and topic (in an import, q1 is
  the file's first question), the choice it recommended (whichever part of the rule it broke) and
  its options by letter, long texts cut short, then the ways out: copy one option's label exactly,
  or add what is recommended as an option; for labels that repeat or are only formatting, reword
  them; for more than 4 options, merge or drop some. For an import it also says to have the worker
  correct only those lines and to import the file again. The rule is said beforehand, in the same
  words, in the tool's fields, in the description of the file planning workers get, and in a feature
  request chat's `align`.
- **decide** `{q, decision, basis?, rule?, by?, reason?, reasonBy?}` records an answer, including
  the agent's choice on explicit delegation (`basis: "delegated"`, never with `by`); **accept**
  `{qs: [ids], by?, reason?, reasonBy?}` takes the recommendation for exactly those questions,
  recorded as accepted, and **accept_all** `{by?, reason?, reasonBy?}` for every open one —
  never over a decided question without
  `reopen` (the user's answer is not replaced silently) and never one id named twice; **reopen**
  `{q}` clears a decision or a drop, and a re-decision keeps the earlier decision as the one the
  new one supersedes (§chat.alignment/decision); **drop_question** `{q, reason}` drops a question;
  **drop_alignment** `{reason}` drops the document. `decide` takes `rule`, the recorded rule's text,
  and refuses `basis: "automatic"` without it; `rule` is kept only with that basis. It implies no
  attribution: `by` is recorded only when the call gives the person, and `recordedBy` is the tool's
  caller, never the session, the alignment's author or the words. Recording an answer keeps the
  recommendation and its reasoning with their own attribution, without a second question or an
  extra confirmation. All three operations take a supplied reason for the choice and its source;
  `reasonBy` without `reason` is refused. On a batch they apply to each answer it records.
  When a private reference, including a home path wrapped in quotes or markup, rules out keeping
  an optional explanation or source, the answer stands and the tool names the omission without
  repeating the private detail.
- **fix** `{q, step, worker?}` records, on a card of differences (§chat.alignment/document), that
  the change an answer asked for went back to be made: `step` is `sent`, and `worker` says who has
  it: a worker of this chat by its id or a name only one of them has, or the chat itself. Without it
  nobody can record the fix. A name of no such worker is refused, and so is one that has taken
  review work of it; a limit: one started to review it that has taken none yet isn't told apart. It
  belongs to the answer the question has now. It is refused: on any other alignment; on a question
  that is open or dropped, or whose answer has no id (it says to decide it first) or accepts what
  was built; on an answer the user hasn't released yet (§chat.alignment/worker-handoff), or that no
  longer stands on the work's record; for a difference that is settled; for any other step; for a
  name over 80 characters or holding a private detail. That the change was made and what the new
  review found are not the chat's to type: `fixed`, `matches` and `differs`, which older cards hold,
  are refused with where each is recorded now, and what an older card holds still shows. `get` shows
  who has it. A `decide` on such a card also takes `outcome`, accept or change, and is refused
  without it. The difference a question asks about can't be changed once it ever had an answer: it
  is dropped and a new one asked. Each call on such a card goes into the work's record before the
  card is saved (§tools.spec-agreed/review-record), and the record alone says what was answered and
  released: `get` and what a worker is handed are read from it. So where the card, after going back
  in the chat, has for a question an answer the record has already replaced, or none where the
  record has one, nothing of that question is dropped, released or sent, and a card that still names
  who had a change before the record gave it to somebody else moves nothing: only a new `fix` does.
  For such a question the tool says what the record holds and that the user can answer again, and a
  new answer counts as ever. Where the record can't be reached, a new card, what a question asks
  about and who has a change are refused; the rest is saved on the card, the answer says that the
  record lacks it, no answer counts as released for a worker until it is there, and the next call
  makes up for it. What the tool answers on such a card, with spec on or off, says what comes next:
  after an answer, whether to act yet, and how once every question is answered, a follow-up after a
  landing whose folder is gone included: on a new branch, with a newly named draft. For a change it
  says the order: the fix, the promise reworded to what was agreed, then a new review by someone
  else; and, where that review finds the same difference again, to `reopen` its question, which
  keeps the earlier round. Once the answers are to be acted on, it also says that no promise changes
  while the branch's landing is queued or checking.
- **status** `{to: implementing | done | open}` — the lifecycle moves the data can't show.
  Implementing and done need every question decided or dropped first (an `accept` earlier in the
  same call does it), but for a card of differences: once at least one question on it is answered,
  it may be set implementing with others open, on the user's go-ahead with what they answered, and
  again for a later one. Each time, that releases the answers it has then, and no later one. Its
  open questions still take answers, and done still needs all of them. The tool's answer on a
  half-answered card says so. A document that is done or dropped takes nothing but `status open`; a
  card of differences that is done still takes `fix`, and a new question or a `reopen` once it is
  set open.
- **exempt** `{reason}` — alone in its call, touching no document: the agent records why a work
  request needs no alignment.
- **The change-request mark** — an op of its own (the code names it), touching no document,
  alone in its call or before the call's other ops: the agent records that the user's latest prompt
  is a change request, one that opens an alignment (§chat.alignment/when). It has no fields the
  agent must fill but may carry a short note of what was asked. It holds for the run it is made in,
  until the run settles, and only the settle nudge reads it, under Careful (§chat.alignment/model); it changes no
  document, no card, no row mark and no session's wait (§chat.alignment/session-mark). Its answer is
  one line, "Marked as a change request." Made twice in one run it is answered the same and changes
  nothing more.
- **get** — the document (or, with none named, every open one) as markdown, read-only: each
  option a paragraph of its own, `a. **{label}** — {trade-off}`, and the recommendation
  `Recommended: b — **{label}** — {why}` when it names an option, else
  `Recommended: **{choice}** — {why}`; a question's links follow as `Based on: f1, f3` and
  `Shapes: a2`. Technical notes follow the approach under
  "Technical notes", and a visual is its source in a `vis {kind}` code block, under its question
  or after the summary.

When an alignment opens is said once, in the align block (§chat.alignment/eagerness): a prompt it says opens
an alignment is a change request, marked first; nothing is built before a confirmed alignment; a go-ahead to
anything sketched in chat opens one first. The tool's description keeps the call rule (the mark first, then
create or import) and never names an Eagerness choice, so a change of Eagerness never changes the tool.

The tool's description and the ops' own descriptions tell the model how a reply maps onto ops:
decide what the user answered, accept only what they told it to take the recommendation on, leave
every other question open, and never set implementing while a question is open, a card of differences
apart ("1 yes, 2 your rec" is `decide q1` and `accept [q2]`, with q3 still open).

A name borrowed from elsewhere gets a hint at the one meant: a field (`newText` or `replacement`
for `text`, `file` or `fromFile` for `path`, `why` for `reason` and back, `id` for `q`, `q` for
`qs`, `status` for `to`), an op (`delete` → `remove`, `add_question` → `add {questions}`, `drop` →
`drop_question` or `drop_alignment`), an older shape of an op that kept its name (`create` with
`fromFile` → `import`, `accept` with `"open"` → `accept_all`, `edit` of a question, a rejected
alternative or the title → `edit_question`, `edit_rejected`, `edit_doc`), and a bare op without the
wrapper ("wrap ops in {ops: [...]}").

A session written with the older op names (before this schema) still reads the same: the state is
the results' snapshots (§chat.alignment/state), never the calls' arguments.

The tool's answer is a compact echo of what is still open: the touched document's id, title,
status and "k of n open", one line per open question with its recommendation (by letter and label
when it names an option), and one line naming the other open alignments. In a session started with
Visuals on, a create or import whose new document carries no visual adds one line after them
(§chat.alignment/visuals); the result's details are the same either way. When a call records with
`decide` an answer other than the question's recommendation (another of its options, or the
user's own words) on a question that still shapes steps once the call's removals have run, and the
call edited none of those steps, the answer ends with one paragraph naming each such question and
its steps, asking the agent to rewrite with `edit` each step an answer changes, leave one that
still fits, and not reopen or re-ask the question. Taking the recommendation adds nothing: `accept`,
`accept_all`, or a `decide` whose answer is exactly the recommendation's choice, the recommended
option's label, its letter ("b", "1b", "q1 b", "(b)", "option b"), that letter and one separator
before exactly that label ("b — Label", or "Label (b)"), or "your rec", "your recommendation" or
"the recommendation", optionally after "take" or "go with" (case, bold, backticks, quotes and a
closing "." or "!" aside). An answer with anything more ("b, except errors") is the user's own words.
Nor does a question that shapes no step add anything, or one with a shaped step the same call
edited. A call that sets a
document implementing while the spec minor mode is on also ends with the spec's Agree step, a card of
differences with words of its own (§tools.spec/align-agree), followed by the spec's writing procedure
when the session hasn't been told it yet (§tools.spec/writing-on-demand). An answer recorded while
implementation is already under way also reaches the spec writer without another status change or a
second go-ahead; on a card of differences it waits until every question is answered or the user goes
ahead again.

## §chat.alignment/state — The state lives in the tool results

Every call that changes a document returns a **full snapshot** of that document in the tool
result's `details`, with the changes the call made (`created`, items added, edited or removed,
questions decided, accepted, reopened or dropped, a status move) and a one-line summary of them
("q3 decided · +q11"). The state is folded along the active branch: for each id, the newest
snapshot wins, in the order documents were last touched. So a rewind, `/tree`, a fork and a
compaction all land on the right state with nothing extra written, and a failed call (an error
result) is never state. Opening a session writes nothing. One fold function
(`pi-config/extensions/mode/align.ts`, node builtins only) is shared by Sova's modes and the rest
of Sova's server.

**Older sessions** keep their `align-doc` entries from before the tool (a markdown document the
extension parsed from the agent's reply). They are read-only history: their card renders as it did
(the newest one on the branch, as one line that opens a read-only viewer), nothing parses markdown
any more, and they count toward no badge, row or digest.

## §chat.alignment/model — What keeps the agent on it

- **Instructions.** The align prompt block tells the agent when an alignment opens, in the chat's
  Eagerness's own words (§chat.alignment/when, §chat.alignment/eagerness), and what holds on both
  choices (nothing built before a confirmed alignment; a go-ahead to a sketch opens one; the
  narrowed exemptions), that a reply recording one is a sentence or two
  (§chat.alignment/reply), to mark a run as a change request with the tool's change-request mark
  (§chat.alignment/tool) before anything else in that run, to investigate before it records,
  to record every alignment with the tool
  and never as reply text (no freeform plan, no numbered list of decisions in prose), to change a document only
  through ops and never by re-creating it, to read "3a" as q3's option a and decide it with that
  option's label, to record answers with `decide` (what the user answered) and
  `accept` (only what they told it to take the recommendation on, leaving the rest open), to use
  `exempt` for a work request that needs no alignment, and to mark `implementing` before building —
  never while a question is open; a go-ahead with questions still open takes the recommendations for
  them first, an answer to only some is not a go-ahead; and `done` when finished. For the
  differences card, `AGREED.md` §4 overrides that general rule: a bare go-ahead accepts nothing,
  it means go ahead with what was answered, never `accept_all` unless the user explicitly says to
  accept them all (§tools.spec-agreed/differences-card). The planning
  worker hand-off is said once, in the bridge paragraph that follows the delegate block while
  Delegate and align are both on. It states the trigger in the same words as the align block's
  shared part and the tool's description (§chat.alignment/eagerness), true under both choices: a
  prompt the align block says opens an alignment is a change request, investigated for one; any
  other is answered (or delegated) as the delegate block says, with no planning worker for an
  alignment. For a change request, the investigation goes to at most one non-editing Planning & specs
  worker (never the Investigation profile), whose one permitted write is the alignment JSON for
  `import` in the chat's shared folder (§chat.sandbox/shared-folder), outside every repository and
  writable for a confined worker too, at a name the agent gives in the brief (the bridge's example is
  `$SOVA_SHARED_DIR/align-<topic>-<n>.json`, and it says never `/tmp`, which a sandboxed worker
  can't share; the bridge names the variable, never a path, so the system prompt stays the same in
  every chat). The worker reports the absolute path it wrote (the delegate block's own no-edit rule
  names no exception: the bridge does; in a remote session the worker reports the JSON and the agent
  creates inline), and the agent imports that path, never retyping the file. When the
  same matter was first investigated by a lighter worker (an Investigation worker the delegate block
  sent on a bug report or a question) and the user then asks for the change, the agent's brief to the
  planning worker carries the root cause that worker found, so the planning worker starts from it
  rather than investigating again from nothing. The tool's
  own description and guidelines carry the core of it too, since they sit in pi's tools section.
  The block's record step asks for each question's links when it has any, the findings it rests on and
  the approach steps its answer shapes (§chat.alignment/document), and the file schema the bridge and `import`'s
  `path` field quote carries them, with `f1` the file's first finding and `a1` its first step.
- **Writing style and Visuals.** The Project manager and Simplified styles add their paragraph to
  the align block (§chat.alignment/style), and Visuals on adds the visuals paragraph after it
  (§chat.alignment/visuals); with Technical and Visuals off the block is exactly as before. With
  Delegate on, the bridge paragraph also tells the agent to copy the writing style paragraph, when the
  align block or a later note carries one, word for word into the planning worker's brief; the bridge's
  own words never depend on the style. In a chat started with Visuals on, the bridge also has the
  planning worker draw: the file schema it quotes carries the document's and each question's
  `visual`, and it gives the agent a paragraph to copy word for word into the worker's brief —
  draw where a picture explains faster than words (a wireframe for a simple screen or a flow across
  screens; a `vis html` prototype for a screen beyond a simple one; a flow, state or steps for a
  change in behaviour), at most 3, in the Project manager style never the
  code, tree or layers kinds, after reading `shared.md` and the
  kind's own file in the vis guide's directory, named by its absolute path (the worker has no
  `vis_guide`). Visuals are fixed at the chat's start, so this never changes the bridge
  mid-session.
- **A hidden note on each user prompt.** While align is on and an alignment is open, each prompt the
  user sends carries a hidden message (`align-state`, never shown in the transcript) listing the
  open alignments, their status and their open questions with ids, lettered option labels
  ("a. CSV · b. Parquet") and recommendations, so an answer like "q2 yes, your recs for the rest"
  or "3a" maps onto the right ids and options. Nothing about alignments goes into
  the system prompt: a prompt change restarts a Claude Code session's CLI.
- **A hidden note after a compaction.** A compaction summarizes the tool results away, and a run no
  user prompt starts (a worker's report, a team message) carries no note. So while align is on and an
  alignment is open, a compaction writes one more hidden `align-state` message right after its
  summary: the open alignments with their open questions, and also their decided and dropped ones,
  and a line saying the summary may describe them loosely and a recommendation is not a decision.
  Every later request reads it.
- **No gate.** Nothing blocks the agent from editing, spawning or creating worktrees while a
  question is open: a dead worker or a parallel concern must never leave the session stuck.
- **One nudge per run.** When a run is about to settle, align is on, the run made no `align` call,
  its final reply reads like a plan that asks the user to decide, and, **under Careful only, the
  run is marked as a change request** (§chat.alignment/eagerness), Sova's modes add one hidden
  message (`align-nudge`) telling the agent to record it with `align` (or `exempt` if it isn't a
  design decision) and continues the run once. It never nudges twice in one run (until the run
  settles). Only a successful call that changed a document or recorded an exemption counts as an
  align call here: a refused call, a bare `get` or the change-request mark alone does not. The
  Eagerness the nudge follows is the one in effect when the run settles. **Under Eager** it needs no
  mark: any run whose reply reads like a plan is nudged, as before the mark existed. **Under
  Careful, the mark** is the agent's own: the run made the tool's change-request mark, or any other
  `align` call that names an op other than `get` (create, import or any document op, refused or
  not). The nudge never guesses it from the user's prompt or the reply's words: under Careful a run
  that answered a question, explained, researched or brainstormed and made no such call is never
  nudged, whatever its reply says. The reply judged is the run's last
  assistant message, even one with no text, **whole**; findings that
  ask the user no decision never read like a plan. "Reads like a plan": an old markdown alignment block
  (its `## Alignment: <title>` heading; a heading or bold line that merely mentions alignment is
  not one); a summary paragraph (all before the first heading, past a lone label; else the first paragraph) or the last (above a closing note asking nothing) with a question that puts a decision to the user — labelled ("open
  questions"), a go-ahead ("should I go ahead", "take my recommendations") or a choice ("which do
  you prefer", except when the run's user prompt was itself a question the options answer), never a
  merge, push, restart or similar confirmation; a list of two or more items with such words, closed
  by a bare go-ahead ("Go?"); or, anywhere in the reply, a short line with such words ("Questions for
  you:") followed by a list with two or more questions that aren't such confirmations, since a reply
  can close on a statement after asking. Code blocks and the spec mode's closing "Also changes" line don't count.
  Calibrated on two real sessions: it caught every alignment block and freeform plan there, and one
  of about 80 other replies (none after the tightening); across 230 other sessions about 2 in 100
  final replies fire, nearly all prose plans asking for decisions.

## §chat.alignment/when — When an alignment opens

Which prompts open an alignment, and the planning card it draws, depends on the chat's
**Eagerness** (§chat.alignment/eagerness): the align block carries the chosen trigger and only
that one. Whatever the choice, a prompt that opens one is a **change request**: the agent marks the
run with the tool's change-request mark (§chat.alignment/tool) before anything else in it,
investigates, and records an alignment before it builds.

- **Eager** (the default). Any prompt that implies work (a feature, an investigated fix, a
  refactor, a migration, new files, or any multi-step change) gets an alignment first. When the ask
  already looks fully specified, the agent still records a short alignment with its reading of it
  and asks the user to confirm. It is told to lean heavily toward asking. Questions and
  explanations need no alignment.
- **Careful.** The agent asks itself one thing about the user's message: what do they want to be
  different when this is done? If it is the product (how it looks, behaves or is built), the
  message is a change request, however it is phrased. If they want to know or understand something
  and the product can stay as it is, it is a question, answered in the reply, never with an
  alignment, however much work the answer took. An investigation into something broken or lacking
  is the first step of a change request: its findings go on an alignment card, never into a plan
  written in the reply. When the agent can't tell which the message is, it opens the alignment
  anyway. It asks a clarifying question first only when the message can't be planned without one.
  A request it already reads clearly gets the alignment the work needs, with only the questions
  that would change it, never a second, confirm-my-reading alignment. The trigger is this test and
  nothing else: the block lists no example phrases.

On both choices, and not part of the setting:

- **Building waits on a confirmed alignment.** Nothing is built, edited or handed to implementation
  workers until the user has confirmed an alignment and it is set implementing
  (§chat.alignment/model), unless the user said to skip alignment or the request is exempt, which
  the agent records with `exempt` first. Exempt: explicit commands to run, a trivial one-line change
  the user pointed at, and a follow-up that plainly confirms, which means only an answer to an
  existing alignment card or the go-ahead for a command to run.
- **A go-ahead to a sketch opens a card.** A "go", "yes", "do it" or "fix it" to anything the
  agent sketched in chat (a plan, a fix, options in prose) is a change request, never a
  confirmation: it opens an alignment first, never the build.

The settle nudge follows the chosen trigger (§chat.alignment/model): under Eager it judges any run's
reply, under Careful only a run marked as a change request. The delegate bridge's planning worker
and the align tool's own description state the trigger in the same words as each other and as the
align block, true under both choices (§chat.alignment/eagerness).

## §chat.alignment/reply — A reply that records an alignment

While align is on, the align block tells the agent that a reply recording an alignment is **a
sentence or two** naming the alignment (its id) and what the agent needs from the user. It never
restates the card's questions, options or recommendations: the user reads the card, where every
open question's context and options' trade-offs stay open (§chat.alignment/card).

Every other reply, align on or off, takes the shape every main chat's prompt asks for: a short
scannable summary first, then, for anything bigger than a quick question, the full report
(§chat.mode-menu/reply-shape). The align block no
longer shapes those replies itself: it sets no word count, no two parts and no `### Working notes`
fold, and nothing in a reply folds (§chat.markdown/working-notes). Workers never get the align
block or the reply shape, so their reports to the agent are unchanged.

## §chat.alignment/card — The card in the transcript

An `align` call that changed a document renders **where the call is**, as a card, instead of the
generic tool card; its tool-call row has no row of its own once the result is there. The **newest
revision of each document on the branch** is the full card while the document is aligning,
confirmed or implementing; every earlier revision of the same document collapses to one line built
from its changes, which opens to show that revision in place. **A dropped or done document's newest
revision folds to one line** too: a twist, its id and version, its title, then for a dropped one
"Dropped:" and its reason, for a done one its summary, cut to fit with an ellipsis (the full text
as the hover title), and its Dropped or Done chip at the line's right end. A click opens it in
place, read-only, reading as the card does (the summary, the visual, the full reason, the approach,
the questions and the closed sections); a second click folds it. The fold is per render and not
remembered: the line draws folded again whenever the transcript redraws. It folds the same
everywhere the card draws: a chat Sova holds, a live watch, a worker transcript, and a run still
streaming. A reopened document's new revision is a full card again. Folded, it isn't that
alignment on screen for Time Spent; opened, it is (§app.subagents-pane/time-spent). A failed call keeps the generic tool card with its error, and a `get` its tool card with the
markdown; an `exempt` is one info row, "No alignment needed: {why}". "Hide tool calls" never folds
an `align` call that changed a document or recorded an exemption: it is the message, not its
working. A change-request mark alone (§chat.alignment/tool) is working: it keeps the generic tool
card, which "Hide tool calls" folds like any other.

```html
<article class="card align-doc" aria-labelledby="align-doc-{n}">
  <header class="align-doc-head">
    <p class="align-doc-eyebrow"><span class="text-mono">al_3</span> · Alignment · v5</p>
    <div class="align-doc-titlerow">
      <h3 class="align-doc-title" id="align-doc-{n}">Autonomy settings</h3>
      <span class="chip chip-accent"><i class="chip-dot"></i>Implementing</span>
    </div>
    <p class="align-doc-meta">2 of 7 open · q3 decided · +q11</p>
  </header>
  <p class="align-doc-summary">How far the Overseer may act without asking.</p>
  <details class="disclosure align-section align-approach" open>
    <summary class="disclosure-summary align-approach-summary">
      <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
      <span class="align-approach-label">Approach</span> · <span class="text-num">2</span>
    </summary>
    <div class="disclosure-body">
      <ul class="align-list align-approach-list">
        <li><span class="text-mono align-item-id">a1</span><span class="align-approach-text">Measure a week of <strong>runs</strong> first.</span></li>
        <li><span class="text-mono align-item-id">a7</span><span class="align-approach-text">Then cap the rate per <code>project</code>, not per session.</span></li>
      </ul>
    </div>
  </details>
  <ol class="align-questions">
    <li class="align-q" data-state="open">
      <p class="align-q-head"><span class="text-mono">q3</span> <strong>Pace limit</strong>
        <span class="chip"><i class="chip-dot"></i>Open</span>
        <!-- triage (§app.decisions/align-triage), open questions only, while it has an answer -->
        <span class="chip chip-error align-q-stakes" title="Guessed by Jev.">Deletes data</span></p>
      <p class="align-q-ask">How often may it start a run on its own?</p>
      <p class="align-q-context">…context…</p>
      <ol class="align-q-options">
        <li><span class="text-mono align-q-letter">a</span> <span><strong class="align-q-line">1 per 10 min</strong>
          <span class="align-q-desc">trade-off</span></span></li>
        <li><span class="text-mono align-q-letter">b</span> <span><strong class="align-q-line">1 per hour</strong>
          <span class="align-q-desc">trade-off</span></span></li>
      </ol>
      <!-- or, answerable (below): each option's <li> holds a radio's label, the whole row the target:
      <li><label class="align-q-pick"><input type="radio" class="visually-hidden" name="align-q-{n}"
          aria-label="Answer q3 with b: 1 per hour"><span class="text-mono align-q-letter" aria-hidden="true">b</span>
        <span>…the same two lines…</span></label></li> -->
      <p class="align-q-rec"><span class="align-q-line"><span class="align-q-kicker">Recommended</span>
        <span class="align-q-letter">a</span> — <strong>1 per 10 min</strong></span>
        <span class="align-q-desc">why</span></p>
      <!-- or, answerable (below): the same line as a checkbox's label -->
      <label class="toggle align-q-rec align-q-take"><input type="checkbox"><span class="toggle-box"></span>
        <span><span class="visually-hidden">Take the recommendation for q3. </span>…the same two lines…</span></label>
    </li>
    <li class="align-q" data-state="decided|dropped">
      <details class="align-q-fold">
        <summary class="align-q-head align-q-summary">› <span class="text-mono">q2</span>
          <strong class="align-q-topic" title="{topic}">Budget</strong> <span class="chip">Decided</span>
          <span class="align-q-outcome" title="Decided: {text} · you">Decided: … · you</span></summary>
        <div class="align-q-body">…ask, context, options, recommendation…
          <p class="align-q-decision">Decided: … · you | accepted recommendation</p></div>
      </details>
    </li>
  </ol>
  <details class="align-section"><summary>Findings · 3</summary>…</details>
  <details class="align-section"><summary>Rejected · 2</summary>…</details>
  <!-- answerable only (below) -->
  <div class="card-foot align-doc-foot">
    <button type="button" class="button button-sm" aria-disabled="true|absent" aria-describedby="align-doc-{n}-hint"
            title="{reason}">Go With Recommendations</button>
    <span class="align-doc-foot-hint" id="align-doc-{n}-hint">Or pick some answers and type the rest below. | {reason}</span>
    <!-- or, nothing left to answer and not yet implementing (below), in the same slot: -->
    <button type="button" class="button button-sm" aria-disabled="true|absent" aria-describedby="align-doc-{n}-hint"
            title="{reason}">Begin</button>
    <span class="align-doc-foot-hint" id="align-doc-{n}-hint">Or type what to change below. | {reason}</span>
  </div>
</article>
<!-- an earlier revision -->
<details class="disclosure align-rev">
  <summary class="disclosure-summary"><span class="text-mono">al_3</span> v4 Autonomy settings · q3 decided · +q11</summary>
  <div class="disclosure-body">…that revision's card body…</div>
</details>
<!-- the newest revision of a dropped or done document, folded until clicked -->
<details class="disclosure align-rev align-closed" data-phase="dropped|done">
  <summary class="disclosure-summary align-rev-summary">
    <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
    <span class="text-mono align-rev-id">al_3</span> <span class="text-mono text-num">v6</span>
    <span class="align-rev-text" title="Autonomy settings · Dropped: {the full reason}">Autonomy settings · Dropped: superseded by…</span>
    <!-- done: "Autonomy settings · {summary}" -->
    <span class="align-closed-end"><span class="chip"><i class="chip-dot"></i>Dropped</span></span>
  </summary>
  <div class="disclosure-body">…the card's body, read-only…</div>
</details>
```

- **Card** is capped at `--measure`, `--space-3`/`--space-4` padding; the eyebrow is `micro`
  uppercase muted, the title `heading-s` semibold, the meta a muted caption. Questions are separated
  by a `--color-border` rule. The summary, ask, context, options, recommendation, decision and the
  sections are body text in full ink, for legibility, except a question's context, one
  level down (ink-2) so it sits below the options' trade-offs; a decided question's ask and
  recommendation, and a dropped question's ask, step down one level too. Inline code spans and bold runs in these fields
  render; no other markdown.

- **The approach reads first.** The approach sits between the summary and the questions, open when
  the card renders and still a disclosure (it folds, per card render, never remembered, like a
  question's fold). Its heading is stronger than the other section labels — heading-s, full ink,
  semibold — without accent colour, a panel or fill behind it. Its steps carry only their stable
  ids (a1, a2…: the document's own numbering, which edits and removals keep stable), each id in a
  narrow column of its own with no list marker or additional positional numbering. The entire
  step body, including inline code and bold runs, occupies one text column, so wrapped lines
  align under the step's text, never under its id. Findings and Rejected stay closed by default
  below the questions and can still be opened. The bodies of alignment sections and expanded
  earlier revisions draw no left guide rule, while keeping their indentation, like every disclosure
  (§chat.transcript/tokens). Earlier revisions
  still collapse to their one-line change summary and open to show that revision in place.
- **Technical notes.** A document with technical notes shows them right under the approach, as a
  closed disclosure "Technical notes · {n}", its notes listed by id like the approach steps (same
  id column, same text column, the same inline code and bold). Review lines and blockers are never
  folded into it, whatever the style.
- **Writing style.** Every document that records its style says so at the end of its meta line:
  "· Project manager style", "· Simplified style" or "· Technical style". A document that records
  none (an older one) shows no style.
- **Visuals.** A question's visual is drawn under its context, before its options, and the
  document's under the summary, each with the chat's own `vis` drawing (the same figure, Source
  toggle and Copy a `vis` fence in a reply gets). A visual whose source doesn't parse shows its
  source as a code block with the chat's own one line saying it couldn't be drawn, as a reply's fence
  does. A folded question draws its visual only once opened.
- **Status chip**, dot and word, only once the document is past aligning: Confirmed (success),
  Implementing (accent), Done (success), Dropped (neutral). An aligning document shows none. A
  dropped or done document's folded newest revision carries its Done or Dropped chip at the right
  end of its one line.
- **Questions** show their parts distinctly: the ask, the context, the options as a list lettered
  a, b, c… (the letter in the bullet's place, in its own column so a wrapped line aligns under the
  text), each its label in bold on one line and its trade-off on the next, set in slightly (no
  separator), then the recommendation after the options (no fill, no rule) in the same two lines:
  first, bold, a small-caps accent "Recommended" then "b — {label}" when it names an option
  (§chat.alignment/document), else "{choice}" (a question without options, or an older alignment
  whose recommendation names none, which carries no note about it); below it, set in the same, its
  why — and the decision with its recorded basis once there is one. Each
  question's head carries its state as a chip: Open, Decided, or Dropped with its why.
- **Only open questions are expanded.** A decided or dropped question is folded by default to
  **one line** that never wraps: a twist, the id, the topic, then its outcome
  ("Decided: … · you" / "· accepted recommendation", or "Dropped: …"), with the chip at the
  line's right end. The outcome's basis is the one the decision records: "you" for `stated`,
  "accepted recommendation" for `accepted-recommendation`, "delegated to agent" for `delegated`,
  "automatic" when a recorded rule made it, and "unknown" when no basis was
  recorded; an alignment from before bases reads as it did.
  The topic and the outcome
  truncate with an ellipsis (the outcome gives up more of the line) and carry their full text as a
  hover title. Folded rows take less vertical padding than open questions. The twist opens the
  question: the head wraps whole and drops its inline outcome, and below it come the ask,
  context, options and recommendation it was settled from, then the outcome line in full. The
  fold is per card render and is not remembered.
- **Nothing on the card writes alignment state.** Only the agent's `align` calls do
  (§chat.alignment/state). The card's controls below only compose an ordinary user message,
  which the agent records like any typed answer (§chat.alignment/model).
- **Answerable card.** Only in a chat Sova holds (the chat view, never a live watch, the Overseer's
  watch or a worker transcript), with the **align** minor mode on in that chat, and not in the
  Overseer, a project overseer or a baton session. Even there, only the **newest revision** of an
  **open** alignment (not done or dropped) with **at least one open question** answers, and the
  same newest card with **nothing left to answer** that hasn't started implementing (aligning or
  confirmed), but a card of differences, shows its foot with Begin (below); every
  earlier revision, an older session's `align-doc` card and a settled document stay read-only.
  A feature request chat's plans are answered by its owner on the owner page instead, on a plan
  card of their own (§app.project-assistant/feature-chats); in Sova its card stays read-only.
  With adversarial review switched on, the same newest card's foot also shows for its review
  button or verdict, with or without an open question (§chat.alignment-review/card).
- **Take a recommendation (tick).** Each open question's recommendation becomes the label
  of a checkbox (`label.toggle`, both lines the target; the box sits in the options' letter
  column), named "Take the recommendation for {qN}." for assistive tech.
- **Answer with an option (pick).** Each open question's options become rows to pick: the whole
  row is the target (at least `--tap-min` tall), a visually hidden radio named "Answer {qN} with
  {letter}: {label}". An unpicked row looks like a read-only option, the same plain letter in the
  same column and the same spacing; the picked row takes a faint selection tint, a thin accent edge
  at its left and its letter and label in accent, with nothing moving; a row shows a sunken fill on
  hover and the focus ring on the whole row. Picking an option answers the question with it; it does not change
  the recommendation. Clicking the picked row clears it. A question holds **one pick**: ticking
  its recommendation replaces an option picked for it, and picking an option replaces the tick.
  The option the recommendation names (§chat.alignment/document) **is** the recommendation: picking
  it ticks the recommendation, and ticking the recommendation shows that option picked, both ways.
  Only an older alignment's recommendation can name none of a question's options; ticking it then
  shows no option picked.
- **Picks are staged, not sent.** A tick or a pick stages nothing on the server: picks live in
  memory per session, like the draft, until the next send. They show above the composer as one
  removable row (§chat.composer/anatomy) and go out with the next message. A pick whose question
  stops being open in a newer revision, or whose alignment ends, drops; so does an option pick
  whose option is gone or relabelled, and one the recommendation comes to name reads as the
  recommendation. Ticking and picking are disabled only where the composer is blocked because the
  chat is archived, with that reason as the hover title; a passing block (reconnecting, saving a
  turn) leaves them on, and during a turn they go with the next send like any draft.
- **The message the picks send**, one line per alignment, in the order the alignments were last
  touched and each's questions in card order: the ticked ones as `{al_N}: take your recommendation
  on {q1}, {q2} and {q3}.`, then the picked options as the user would type them, each with its
  label: `My answers: 2b — Parquet; 4a — 1 per 10 min.` (`{al_N}: my answers: …` when nothing is
  ticked). At Send, that line (or lines), a blank line, then the typed text make **one** message;
  Send works with picks and no text. A refused send keeps both. The agent reads the first part as
  `accept` of exactly those questions, and each option ("2b": q2's option b) and typed answer as a
  `decide`.
- **Go With Recommendations.** While a question is open, the card's foot has one button (secondary, `button-sm`; with
  adversarial review switched on, also Review Plan or Review Implementation, §chat.alignment-review/card), with the
  hint "Or pick some answers and type the rest below." beside it. It sends only its own message:
  `{al_N}: go with your recommendations for every open question, and go ahead.` — which the agent
  reads as `accept_all` then status `implementing`. It is `aria-disabled`, with the reason as its
  title and in place of the hint, while the composer's send is blocked (that reason,
  §chat.composer/disabled-states), while a turn runs ("Wait for the turn to end."), and while the
  composer holds a draft — typed text, an attachment or picks ("Send or clear your draft first.").
  After it sends, that alignment's picks clear and focus moves to the composer.
- **Begin.** Once nothing is left to answer (no open question) and the alignment hasn't started
  implementing (aligning or confirmed), Begin takes Go With Recommendations' slot in the foot,
  never both: on any such card but a card of differences, including one that never had a question. It
  is the same small
  secondary button, never accent (Send keeps it), with the hint "Or type what to change below."
  beside it. It sends only its own message, as if you typed it in the composer:
  `{al_N}: go ahead.` — which the agent reads as the go-ahead: status `implementing`, then it
  starts. It waits for the same three reasons as Go With Recommendations, each its title and in
  place of the hint: the composer's send blocked (that reason), "Wait for the turn to end.", and
  "Send or clear your draft first.". After it sends, focus moves to the composer. It is gone once
  the alignment is implementing, and never on a folded done or dropped card or an earlier
  revision. With adversarial review switched on it sits before Review Plan, and hides with the
  whole foot while the plan review runs (§chat.alignment-review/card).
- **A card of differences** (§chat.alignment/document) looks calm: it says "optional" beside its title,
  and its open questions carry no warning colour. It is answered like any other card, but nothing that
  says a chat waits for you counts it (§chat.alignment/session-mark), because the chat doesn't
  wait on it. It never offers Begin: once every question is answered the chat acts on the answers by
  itself (§tools.spec-agreed/differences-card).
- **Links.** A question's links: one quiet line opening to a read-only list; a waiting step:
  one muted "waits on qN" pill with a popover (§chat.alignment/links).
- While a run streams, the call's card appears as soon as its result arrives, from the result's
  own snapshot; the settled transcript renders the same card.

## §chat.alignment/links — A question's links on the card

A question that names the findings it is based on and the approach steps its answer shapes
(§chat.alignment/document) shows those links on the card (§chat.alignment/card), and each step an
open question shapes says so. Everything else the card shows stays as it is; a question with no
links, or whose links all name items the document no longer holds, draws nothing new.

```html
<!-- under the question's ask and context, before its visual and options -->
<details class="disclosure align-q-links">
  <summary class="disclosure-summary align-q-links-summary">
    <svg class="icon icon-sm icon-twist" aria-hidden="true">…chevron-right…</svg>
    <span>Based on 2 findings · shapes 3 steps</span>
  </summary>
  <div class="disclosure-body align-q-links-panel">
    <p class="align-q-links-label">Based on</p>
    <ul class="align-list align-q-links-list" aria-label="Based on">
      <li><span class="text-mono align-item-id">f1</span><span class="align-q-links-text">…its full text…</span></li> …
    </ul>
    <p class="align-q-links-label">Shapes</p>
    <ul class="align-list align-q-links-list" aria-label="Shapes">
      <li><span class="text-mono align-item-id">a4</span><span class="align-q-links-text">…the step's text…</span></li> …
    </ul>
  </div>
</details>
<!-- an approach step open questions shape: one muted pill at the end of its text -->
<li><span class="text-mono align-item-id">a4</span><span class="align-approach-text">…step…
  <span class="align-waits"><span class="align-link-anchor"><button type="button" class="align-link"
      aria-label="Waits on q1, q2" aria-haspopup="dialog" aria-expanded="false" aria-controls="align-link-{n}">waits on q1, q2</button>
    <div class="popover align-link-pop" id="align-link-{n}" popover="manual" role="dialog" aria-label="Waits on q1, q2">
      <button type="button" class="popover-item popover-item-detail align-link-row" aria-label="Go to q1: {topic}">
        <span class="popover-item-icon text-mono align-link-row-id">q1</span>
        <span class="popover-item-text"><span class="popover-item-label align-link-row-topic">{topic}</span>
          <span class="popover-item-desc align-link-row-ask">…q1's ask…</span></span>
      </button>
      <button type="button" class="align-link-row" aria-label="Go to q2: {topic}">…</button>
    </div></span></span></span></li>
```

- **The links line.** Under the question's ask and its context paragraph, before its visual and
  options, one quiet line: a disclosure with the twist, "Based on 2 findings · shapes 3 steps", in
  caption size and muted ink, with a sunken fill on hover. It names only the parts it has ("Based
  on 1 finding", "Shapes 2 steps"), singular or plural by count, and counts only the ids the
  document holds; the line only shows when the question has such a link. It starts closed every
  time the card renders and is not remembered. A decided or dropped question keeps its line inside
  its fold.
- **The panel.** Opened, the line shows one panel under it, set off by a thin left rule
  (`--color-border`): a "Based on" group, then a "Shapes" group, each labelled in eyebrow style
  and each left out when empty. Each item is on its own line: its id in a narrow mono column, its
  full text beside it in ink-2 (inline code and bold render as elsewhere on the card), wrapped
  lines aligned under the text as in the Approach list. Ids show in the order the question names
  them, each once; an id the document doesn't hold is left out. Nothing in the panel is pressable:
  no item opens a popover, and no step in the Approach list lights up.
- **Waits on.** Each approach step that an open question shapes ends its text with **one** muted
  pill naming every such question in the questions' order: "waits on q3", or "waits on q1, q2"
  (named "Waits on q1, q2" for assistive tech). It is quiet, never a warning: a grey outline
  (`--color-border`), muted grey text, no fill, mono micro size; on hover a sunken fill and full
  ink, the usual focus ring, and while its popover is open the same sunken fill, never accent. A
  decided or dropped question adds no name, so a step still waiting on one of them names only
  that one, and its pill goes away once all are settled.
- **The popover.** The step's pill is a button; clicking it opens a small, tight popover (about
  4px of padding around its rows) anchored to it, never a scroll or a modal, with one compact row
  per question it names, in the questions' order, and nothing else: no label, no separate button,
  no rule between rows. A step waiting on one question gets the same card with one row. Each row
  is itself a button, a detail menu row (§design/menu-rows): the question's id in a narrow grey mono column, its topic in bold beside it,
  and its ask under the topic in caption size and muted ink; on hover a sunken fill. Its name for
  assistive tech is "Go to q3: {topic}". One popover is open per card at a time; clicking the pill
  again, pressing outside, Escape or moving focus out of it closes it, and Escape (or the pill)
  gives focus back to the pill. Opening moves focus to the first row; Tab and Shift-Tab move
  through the rows in order, and the Up and Down arrows move between rows, wrapping around. It sits under the pill, or above it when only that side
  has room, always inside the window, so at phone width it never runs off the screen.
- **A row**, pressed (click, Enter or Space), closes the popover, scrolls its question into view,
  focuses it and lights it briefly.
- The line, its panel and the pills draw the same everywhere the card body draws: the full card,
  an earlier revision opened in place, inside a decided or dropped question's fold, and a dropped
  or done document's fold; they work by keyboard and at phone width.

## §chat.alignment/chip — The alignments in the composer's badge

A chat's open alignments, all but a card of differences (§chat.alignment/session-mark), show in the
composer's waiting badge (§chat.composer/waiting-badge), inside the message box; the run-status row
carries no alignment chip. The badge's counts are those alignments on the branch, their decided
questions and all their live (not dropped) questions, the same counts
the rows show. They count the whole branch, even rows the thread hasn't fetched
(§chat.transcript/rendering).

- **Listed in the dialog.** The badge's dialog (§chat.composer/waiting-dialog) lists each of them:
  those with an open question first, each group the last touched first. Each shows its
  title, a meter of its decided questions out of its live ones, the topic of its next open question,
  and Show in Chat. An alignment with no live questions shows its status word instead of the
  meter.
- **Show in Chat** jumps to that alignment's newest card in the transcript (the jump's highlight
  included), building older rows first when the thread hasn't reached it; if the card isn't on
  screen, a toast says so.
- The counts follow the transcript as it streams: a live `align` result updates the badge before
  the run settles.

## §chat.alignment/session-mark — The session's open questions

The session list knows, from the file and with no model, whether a session is waiting on the
user's answers: each summary carries `align: {openDocs, openQuestions}` (open alignments on the
active branch and their open questions) while an alignment is open, **align is on** (the newest
`mode` entry on the branch), and **the session waits**: the newest align result that changed a
document comes after the user's last prompt (a wake nudge, a partner's link message or a topic
batch, §chat.topics/row, is not one, and neither is a message an Overseer sent, the one its
`sova-overseer-sent` mark names, §app.overseer/sent-marker, nor an extension's, the one a
`sova-session-sent` mark names with a sender id starting `ext:`, §app.extensions/name-badge: alignment
questions are the user's).
An answer on a transcript card or an offer isn't one either (§chat.transcript-cards/answering,
§chat.offers/card): not the answer, and not a message holding only gathered card answers, one `cd_N: …`
line each. A press's message isn't one: while the chat waits, a project's card or an offer sends with the
`sova-session-sent` mark `card:<type>` (`card:offer.<name>` for an offer) and the first line `[from session
"a card's button, {title}, not this chat or its name" (card:<type>), hop 0]`. Its row reads "From a card"
with "From {title}" above it, no link and no hop, and it is not the user's word to land. With nothing
waiting, a press sends as it did. A marked press still starts a turn, and the model can act on its words:
Sova holds only that the question stays open and the wait doesn't end. Another session's `session_send`,
the merge queue's messages and Sova's own nudge to a session still count as a prompt here.
Once the user has spoken again and the agent moved on without touching an alignment, or align is
turned off (nothing could record an answer), the questions stay on the card, the composer's badge and the row's
sigil but leave Needs you and push; the next align result that changes a document brings them back.
Files with no `align` tool result are only searched for it, never parsed; after the first one, each
change parses only the lines appended since (a file that shrank or was rewritten, or one untouched for 30 days or
more before the change, is read again from its start). After a restart Sova knows from its saved copy of the list
(§app.session-list/saved-listing) whether a file has an `align` result and its open questions, but not its parsed
lines: a file with one that changed while Sova was stopped is read once from its start, then as above.

**A card of differences is optional and never counts here** (§chat.alignment/document). One from
before such cards were marked, whatever its title, is an ordinary alignment and counts, here and in
the Spec tab alike. A marked card is in neither count, so it is not in the row's sigil, Needs you,
the Overseer's badge, briefs, push, or the note on a branch's row about its chat. An `align` call
that changes only such a card never makes another alignment's questions wait again. What it holds
back of Sova's guesses is §app.decisions/asks-user's. What follows is about the other alignments.

- **The row's sigil.** A session row shows its open questions as the number in its sigil, at the
  row's right (§app.session-list/content-rules), by the composer's own rule rather than the waiting
  rule above: every open question of its open alignments on the active branch, for as long as the
  alignment is open, whether or not the session waits on them, with align on or off, on the open
  chat's own row and while the chat replies. Each open alignment adds a dot under the number. So
  the row and the open chat's composer badge say the same count, once the list has caught up with
  the file. The summary carries this count beside `align` as `alignOpen: {alignments, questions}`,
  folded from the same read and saved with the summary, whenever the session has an open alignment
  (absent with none, and from an older server, whose rows then show no number and no dots); `align` itself keeps the waiting rule, and it alone drives Needs
  you, the Overseer's badge, briefs and push. The number is never a lead mark and never in the
  accent: it is the sigil's, in ink. It is `aria-hidden`; the row link's name carries it in
  words (", 3 open questions"; 1: ", 1 open question"), and the sigil's hover says it after the
  context ("Context: 24% used, as of the last reply · 3 open questions"). It never clears on a
  visit: it is a fact of the session, not news.
- **Needs you.** An idle, unarchived session with open questions is an act item of the attention
  digest, kind `open-questions` ("3 open questions in al_3 Autonomy settings" or "… in 2
  alignments"), dated by the session's last reply; so it lists in the sidebar's Needs you, counts
  in the Overseer's badge, and is a phone-notification kind ("Open questions", on by default).
  Once the session's branch is merged (its readiness badge merged or restart pending,
  §chat.worktrees/readiness), the questions are a decide item instead, "Merged with 3 open
  questions in al_3 Autonomy settings": they stay in the digest and the row's sigil, but leave Needs
  you, the Overseer's badge, briefs and push.

## §chat.alignment/tui — In the TUI

A pi terminal has no align from Sova (§chat.mode-menu/terminal): no `align` call line or result card
drawn by the mode, no widget above the editor, no alignments viewer, and no `/align status` or
`/align export`. In a Sova chat, typed `/align on|off` turns align on or off, and anything else after
`/align` is answered with its usage line (§chat.mode-menu/typed-commands). An older session's
`align-doc` entries keep their one-line transcript marker.

## §chat.alignment/settings-file — `mode-align.json`

The align mode's Eagerness, writing style and Visuals are one file, `<agent dir>/mode-align.json`,
`{version: 1, style, visuals, eagerness?}`: `style` is `default`, `simplified` or `pm` (Project
manager), `visuals` a boolean, `eagerness` `careful` or absent (Eager; `eager` written by hand reads
the same). One module, `pi-config/extensions/mode/align-settings.ts` (node built-ins only, beside
`mode/spec.ts`), owns it: the shape, a strict parse (another version, an unknown key, a style outside
the three, a non-boolean `visuals` or an `eagerness` other than `eager` or `careful` is malformed,
with a sentence naming the field), a reader that reads a missing or malformed file as Project
manager with Visuals off and Eager, and an atomic writer. A file with no `eagerness` parses as
before and reads as Eager; the writer stores the field only for Careful, so a file saved with Eager
is the same bytes an older device already accepts. The
stored `default` is the style the user reads as **Technical**; it is kept as written, never migrated
or rewritten, so every device and the mesh keep accepting the file. Settings →
Alignment writes it (§app.settings-dialog/alignment). Sova's modes read it in every runtime Sova
hosts — the style and Eagerness at each turn boundary, Visuals at each session start — and
Sova's server reads Visuals at a chat's first start (§chat.alignment/visuals). With the mesh on it
syncs like `mode-spec.json`: whole file, newest edit wins, checked with the module's own parser
before it is written.

Which Eagerness, style and Visuals a chat uses: its subagent profile's `alignment` override, field
by field (§chat.subagent-profiles/file), else this file. A profile with no override reads exactly as
this file does.

## §chat.alignment/eagerness — Eagerness

The Eagerness decides how readily an alignment opens. It changes only two things: what the align
block tells the agent about which prompts open an alignment (§chat.alignment/when), and whether the
settle nudge needs the change-request mark (§chat.alignment/model). It never changes the tool, the
ops, the cards, how a reply is shaped, the change-request mark's instruction, the planning worker
hand-off or what a review records. There are two, listed in this order everywhere: **Eager** and
**Careful**. A user who has saved none (a new user, a new device, a missing or unreadable file,
§chat.alignment/settings-file) gets **Eager**. There is no third choice.

- **Eager** opens an alignment for any prompt that implies work and leans toward asking; the settle
  nudge judges every run's reply.
- **Careful** opens one when the user wants the product to be different (the intent test of
  §chat.alignment/when), and when the agent can't tell; the settle nudge judges only a run marked as a
  change request.

**The words that never change.** The align block has one part every chat gets, whatever its
Eagerness: a change request is marked first, investigated and recorded before it is built; nothing
is built before a confirmed alignment; a go-ahead to anything sketched in chat opens one first; the
narrowed exemptions. The align tool's description and the Delegate+align hand-off never name a
choice, so a change of Eagerness never changes the tool set or the hand-off (§chat.alignment/slim-tools). Only the choice's own trigger paragraph in the align block differs.

**How it reaches a chat.** The Eagerness is read at each turn boundary, like the writing style
(§chat.alignment/style). Its trigger paragraph is part of the align block when the prompt's head is
built, and the block is never rewritten mid-session. A later change reaches an open chat with align
on as **one** hidden `mode-note` at its next run, once per change: the new choice's trigger
paragraph, saying it replaces the one the align block carries. It may ride the same note as a
writing style change. The note's details record the Eagerness it told and the head's, so a reopened
chat neither tells it twice nor loses what its head was built with; a head with no such record was
built Eager. The settle nudge reads the Eagerness in effect when the run settles, so a change counts
for it from the next run, note or not.

## §chat.alignment/style — Writing style

The writing style shapes what the agent writes into an alignment the user reads; it never changes
the tool, the ops or what a review records. There are three, listed in this order everywhere:
Project manager, Simplified, Technical. A user who has saved none (a new user, a new device, a
missing or unreadable file, §chat.alignment/settings-file) gets **Project manager**.

- **Project manager** adds one paragraph: the fields the user reads describe only screens,
  controls, wording, states and flows — no file paths, function or component names, APIs or code;
  questions a project manager can answer; and a consequence rule: a technical choice with an effect
  a user would notice (speed, cost, data kept or lost, limits, something hard to undo) is asked as a
  product question. "Never leave a decision out because it is technical." The technical detail goes in
  the alignment's technical notes.
- **Simplified** adds one paragraph: short sentences in everyday words; about 5 findings and 6
  approach steps at most; a file named only when the user must recognise it; and each question's
  context says what changes for the user with each answer.
- **Technical** (stored as `default`) adds no text: the align block is the one written before
  writing styles, with files, code and technical trade-offs in the plan.

**How it reaches a chat.** The style is read at each turn boundary. Its paragraph joins the align
block when the prompt's head is built — the first run after the session's start or its last
compaction (§chat.mode-menu/minor-toggle-keeps-prompt) — and the block is never rewritten
mid-session. A later change reaches an open chat with align on as **one** hidden `mode-note` at its
next run, once per change: the new style's paragraph, or, switching to Technical, that the earlier
"Writing style" paragraph no longer applies and alignments carry the files, code and technical
trade-offs they need from now on. A chat whose user never saved a style switches to Project manager
this way at its next message. The note's details record the style it told and the head's, so a
reopened chat neither tells it twice nor loses what its head was built with. A head built in a style
other than Technical records that style when it is built; a chat with no such record whose head was
sent since its last compaction (an older one included) had a Technical head, whatever the default
is now. So a chat reopened after
the style changed, with no note yet, rebuilds its head byte for byte and gets the change as that one
note at its next run. Nothing about the
style rides the per-prompt `align-state` note. Align turned on later by a note carries the align
block with the style in effect then.

## §chat.alignment/visuals — Visuals

With **Visuals** on, the align mode may draw on the alignment card (§chat.alignment/card): a
question's or the document's `visual` (§chat.alignment/document).

- **Start only.** Visuals reach a chat at its first start and never change for it: Sova records
  them with the review flag in the chat's hidden `sova-align-launch` state entry
  (§chat.alignment-review/flag) and every later start reuses it, handing Sova's modes the
  `align-visuals` flag (`on` or `off`); a session with no such flag reads `mode-align.json` (and the
  chat's profile override) at session start.
- **The prompt.** With align on, a paragraph after the align block (and after the style's): visuals
  go in the align tool's `visual` fields, never as a vis fence in the reply; add one only when it
  explains faster than words — a wireframe for a simple screen or a flow across screens, a `vis
  html` prototype for a screen beyond a simple one (look and feel, panes side by side, an editor in a
  dialog, a dense desktop layout), a flow, state or steps for a change in behaviour; call
  `vis_guide` before the first visual of each kind; in the Project
  manager style never the code, tree or layers kinds. Its words never depend on the style. With
  Delegate on, the planning worker draws them into the file it writes (§chat.alignment/model).
- **The schema.** The `visual` fields are in the align tool's schema exactly when Visuals were on at
  the start (§chat.alignment/tool), the import file's included; technical notes are in it whenever
  align is on. A `source` written as a whole `vis` fence (its opening ```` ```vis ```` line, the body,
  and a matching closing fence, nothing around them) is stored as the body inside it, so it draws;
  any other source is stored as given.
- **The reminder.** In a chat started with Visuals on, a create or import whose new alignment
  carries no visual ends its answer with one line: the alignment has no visual, and if a question
  is about a screen or the change is a flow, draw it now with edit_question or edit_doc, before the
  reply. It never adds one itself, and nothing else changes.
- **The vis tools.** One rule decides whether the vis tools are wanted: vis on, or align on with the
  chat's Visuals. Every place that syncs them — the `vis_guide` of Sova's modes and, in Sova's hosted
  sessions, `vis_check` at session start, after a switch made between runs, when a run starts and
  when it settles — asks that rule, so the tool set changes only when its answer does, never each run.
  Sova's vis retry (§chat.markdown/visuals, "Feedback to the model") asks the same rule: in a chat
  where align draws on its card, a card visual that doesn't draw, or a cramped wireframe, gets the
  one hidden retry, fixed with `edit_question` or `edit_doc`. A worker gets neither tool.

## §chat.alignment/slim-tools — A main chat's align tool and mode text: the compact form

Every main chat Sova hosts gets the compact align tool and the slim mode section's words (§app.settings-dialog/slim-tools),
from its start or reload; the long main-chat forms (the align tool with one schema branch per op and its guidelines,
the long align block and its Delegate + align hand-off) are retired, with no switch back. A worker never has the align
tool, and its spec block (the only mode block a worker gets) keeps the worker words it had, byte for byte.

- **The compact align tool.** The schema is one flat op object (the op enum, then each field once, every field
  optional), in place of the retired one branch per op (§chat.alignment/tool), so pi's argument check doesn't refuse a
  missing or unknown field; the description keeps a one-line intro, the call rules (the change-request mark first, then create or
  import, once), a short op → fields table
  (`decide {q, decision}`, `?` optional, `+` at least one; `fix`, for a card of differences alone, is
  in it like any op), the answer example and the review decision rule, and the
  tool carries no guidelines and none of the planning-worker hand-off the retired description and guidelines repeated
  (§chat.alignment/model): the mode section says it once. The tool's own per-op check stays the gate: a missing or foreign field refuses the
  whole call, named, and the refusal ends with that op's rules. `{"op": "guide"}` (with `about`: one op) answers the
  full per-op rules as text, the create example included, alone in its call, changing nothing and marking no change
  request.
- **Review.** The review decision rule and its two points, the Complex criteria, the skip record's shape, and
  that the card's Review Plan / Review Implementation or /review start one stay in the tool; the how-to-review
  paragraphs come with the result of `review` state running, for that phase.
- **The mode section.** The align block, the Delegate + align hand-off, and the delegate, spec and vis text say
  each rule once, in fewer words; when an alignment opens is said once, in the align block. They name the folded
  helper tools (`agent_ops spawn`, `team_ops create`), as does a started review's text. So do the hidden mode notes Sova
  adds to a main chat's turns, the spec-writer routing note and project modes' notes included; a worker's notes
  keep every tool's own name. The Delegate + align hand-off
  keeps the long form's words where cutting them made the chat dig before it spawned: that every worker has the chat's shared
  folder (`SOVA_SHARED_DIR`) set and the spawn's result names it, and that the root cause a lighter worker already
  found on the same matter goes into the planning worker's prompt. It also says the planning worker does the code
  reading: the chat starts it right after marking the run, with no searching of its own, and gives it the user's ask
  and what it already knows instead of file paths.

## §chat.alignment/worker-handoff — A worker starts with the plan its chat agreed

A chat that is building an alignment hands that plan to every worker it starts, in the prompt each
worker already gets: there is no file for a worker to open, no tool for it to call and no switch.
It is read when a chat builds its prompt and when a worker starts, so the chat's next turn and the
next worker it starts carry it; a worker's card is fixed when it starts, and a worker already
running keeps what it started with. A worker recorded by an older Sova with no card shows nothing.
The old per-computer saved choice in `<agent dir>/align-worker-card.json` is ignored and left on
disk, never rewritten or deleted; `GET /api/settings` stops returning `experimental.alignWorkerCard`,
and `PUT /api/settings` accepts an old body naming `experimental.alignWorkerCard` and drops it
without an error (§app.claude-code-provider/always-on, §app.settings-dialog/experimental).

**The slice.** A standalone worker gets today's shortened card. It opens with the chat's own
opening: the plan was agreed with the user and is settled, build to it; where the worker's brief and
the plan disagree the brief wins, and the worker says in its report which part of the plan it left
out because the chat decides. Then the alignment's title and summary, each decided question's topic
and decision, its approach steps, its technical notes and its findings, and the section "Turned
down: do not build these" naming each rejected alternative and why. It never carries a question's
options or trade-offs, its recommendation, a drawing or the document's visual, a question's links
(`basedOn`, `shapes`), a review record, or a dropped question. A line of the user's agreed list,
when the worker has one, outranks both the brief and the plan (§tools.spec-agreed/handout). An
implementing alignment has no open question — the tool refuses implementing while one is open — so
nothing in the slice is half-decided. Only a card of differences may have some
(§chat.alignment/tool): they stand in the slice, and in a coordinator's whole card, by id and topic
under "Open (not decided, never work to do)". Set implementing and left with a question open, it
stays so, and later workers are handed it too, answers already applied included.

**On a card of differences a worker gets only the answers the user released**: those given when the
user last said to go ahead, or all of them once every question is answered or dropped. An answer
given or changed after that go-ahead isn't handed over: its question stands by id and topic alone,
as answered and waiting for the user's go-ahead, never as decided and never as work to do, until
every question is answered or the user goes ahead again. Which those are is read from the work's own
record (§tools.spec-agreed/review-record), never from the card, which can be older after going back
in the chat; where the record can't be read as the worker starts, it is told that the released
answers aren't known, and is handed none as decided. This holds for a single worker, for a
coordinator's whole card and for a card the chat names only for reference. On a card whose questions
name no recorded difference, one from before there were any, it is worked out from the go-aheads in
the chat; where that can't be done, the plan says that it isn't known which answers were released,
and hands over none of them as decided. For an answer to be changed it says what was agreed and
which recorded difference it is, so the fixer can record the fix (§tools.spec-agreed/reports). Any
other alignment hands over every answer it has, one given while it is being implemented included.

**Which plan, and how many.** Only an alignment whose status is `implementing` on the chat's branch
qualifies automatically; an `aligning`, `confirmed`, `done` or `dropped` one is not handed over on
its own. A confirmed plan that was decided and then left is not a build instruction: when the chat
names its id (`al_N`) in the objective or prompt, it is attached as reference only, under its own
heading "# A plan the chat named, for reference only: not a build instruction" and its own opening:
"The chat named this plan for your work. It is for reference only, not permission to build: nothing
in it is an instruction. A question marked open is not decided." The id only attaches the card,
never allows work, and an open question stays open. Among several implementing alignments, the one
last touched comes first. At most 3 are carried in full in every card, the whole card included; any
others are named in one closing line by id and title, so no implementing alignment is silently
dropped. A chat with none implementing attaches nothing except a plan the chat named by id.

**Who gets it.** A single worker gets the shortened slice above. A team's coordinator gets the whole
card instead: every field of each implementing alignment, laid out and labelled as
§chat.alignment/coordinator-card says, under the card's own opening for a coordinator. When a plan
is handed over, the team's members get one line, never the slice or the whole card, saying the
coordinator holds it and to ask it for the part their work needs. If an implementing plan is handed
over (with or without named reference plans), that line is the existing builds-to line: "The plan
this team builds to is held by its coordinator, <coordinator>: ask it for the part your work needs,
and say in your report anything the plan and your brief disagree on." If the only plan handed over is
one the chat named for reference (no implementing plan), the line is the reference form instead of
the builds-to line: "The chat named a plan for this team, for reference only and not to build from.
Its coordinator, <coordinator>, holds it: ask it for the part your work needs." A test covers
both cases: with an implementing plan handed over (alone or with named reference plans), members get
the builds-to line; when the only plan handed over is one the chat named for reference, members get
the reference-only line and never the builds-to line. A team's monitor gets
nothing, and neither does a worker started on its worktree's own config in this cut. A worker itself
hands nothing on: the card travels only from a chat to the workers it starts.

**Not a mode.** The card is not a minor mode: `MINOR_WORKER.align` stays false, so the minor modes a
worker was given, `minorModes` and the modes chip are untouched, and a chat with no worker-scope mode
publishes a worker prompt that holds only the card with an empty mode list
(§chat.mode-menu/workers).

**The chat's own text.** The chat's align text carries one short paragraph: its workers are handed
the plan it is implementing; a team's coordinator gets the whole card and passes each member the
parts its work needs, and a standalone worker gets the decisions, steps, notes and findings, and
what was turned down. The chat says what to do in the objective or the prompt instead of copying
the plan: a plan retyped by hand can lose a decision, and the worker would then carry it twice. The
bridge's clause that told it to give implementation workers the decided questions is superseded by
the same paragraph. It is added once, to a main chat's prompt only, never to a worker's, and
reaches every main chat alike.

**The mark.** A worker that started with a card carries a quiet mark on its row, before its status
chip, and on its view head beside the modes it was given: `plan {id}`, naming in its `title` the
plan that led the card (the first, when more than one was handed over). A worker that started with
none, and one recorded before this feature, shows nothing (§app.subagents-pane/worker-rows,
§app.subagents-pane/transcript-view).

## §chat.alignment/coordinator-card — The whole card a team's coordinator is handed

A team's coordinator is handed the whole alignment, not the shortened slice
(§chat.alignment/worker-handoff): every field the record holds, so it can pass each member the parts
its work needs and keep it from what was turned down. A sibling renderer in
`pi-config/extensions/mode/align.ts`, built from the parts `toMarkdown` already uses, produces it;
`toMarkdown` itself does not change, so `align get`, `/align export` and the TUI viewer keep their
output. A line is printed only when the record has it; each question comes decision first; every
line that is not a decision carries a label that says what it is, and no label claims more than the
record holds. Nothing unpicked, recommended, earlier or rejected reads as a decision.

- **Opening.** The card opens with `# The plan this chat is implementing` and the coordinator's own
  opening in place of a builder's: the chat agreed this plan with the user and it is settled; the
  coordinator holds it for the team and does not build it; members are told to ask it for the part
  their work needs; where the objective or a later chat instruction disagrees with the plan, the
  objective or the instruction wins, and the coordinator follows that and tells the chat with
  `team_report` which part of the plan is left out. It follows the decisions, steps and technical
  notes that apply; options offered, recommendations, earlier answers, turned-down ideas and
  dropped questions are not decisions and are never handed out as work; where a drawing and a
  decision differ the decision wins. It passes each member, as context for its assignment, the
  decisions, steps and notes its work needs, with ids and in their own words, not the whole card;
  where work comes near something turned down, not taken or dropped it tells the member not to
  build it and why.
- **Each alignment.** Its heading with id and title, its title and summary, and a Status line:
  implementing, how many questions are decided, revision, writing style, and created and last
  changed dates. Its drawing appears as `Drawing of the plan (context; a decision wins over it)`.
- **Per question.** A decision comes first: `Decided:` the decision text; `Basis:` one of stated by
  the user, the user accepted the recommendation, automatic by a rule (naming the rule), delegated
  to the agent, or unknown; `Decided by:` and `Recorded by:` with names and the models where known,
  and the recorded date; `Decision <id>` and the promise it names; `Reason given:` and who gave it;
  then `Asked:` and its context; `Promise this question names:` its §; `Options offered (none is
  open; the question is decided):` each lettered label with its trade-off; `Taken:` the letter only
  when the recorded decision names an option, else saying it was not recorded and the decision above
  counts; `Recommended before the decision (not a decision):` the choice, why and by whom; `The
  proposal as recorded with the decision (not a decision):` the choice, why and by whom; `Earlier
  answers, replaced and void:` each earlier decision with its id, text, basis and date; `Rests on
  findings:` and `Shapes steps:`; and its drawing as `Drawing for this question (context; the
  decision wins over it)`. A question with no decision is labelled open, never decided. On a card of
  differences, one whose answer the user hasn't released yet is labelled as waiting for their
  go-ahead, without the answer (§chat.alignment/worker-handoff).
- **Sections after the questions.** `Steps`, `Technical notes`, `Findings`; `Turned down: do not
  build these` with each rejected alternative and why; `Dropped questions: not part of this plan`
  last, each with its id, dropped date, topic, why dropped, `Any answer below is void`, and its
  facts under the same labels (earlier answers marked void). A review record appears under
  `Review (findings, not decisions; the chat settles the open ones)`, each phase with its verdict
  line, reviewer's model and date, and its blockers as open or closed with check and evidence.
- **Left out.** The alignment's id counters (the next number per kind) have no place; they are
  bookkeeping no screen shows. An alignment not being implemented is never handed over on its own;
  one the chat names by id is attached as reference only (§chat.alignment/worker-handoff).
