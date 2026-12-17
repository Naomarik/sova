# §app/spec-signoff — Sign off every directly changed promise before Ready

For work under Spec, Sova checks the version that would actually leave the project. One local
work record, one calculation of what needs checking and one verifier serve Spec, worktree status
and delivery. The chat's history can name who did something. It cannot tell us everything that
changed, or certify the result.

**Ready is for this snapshot.** Keep the usual done mark, commit, cleanliness, checks and docs-fit
rules where they apply. Require a stable, complete account of the session's and its workers' net
promise changes, no outstanding decision or conflict for that work, exactly one current independent
pass per required promise and current writer verification for each changed accepted promise.
Even an empty set needs a complete comparison. Unknown coverage isn't zero.
Neither a count nor a saved Ready flag authorizes anything. Don't hold for a busy chat alone.
On an unserved worktree the same test holds **Done**. Without Git or a queue, Spec can finish
for this version without claiming an approval, merge or official update.

**Progress.** Beside Inputs show compact counts of new and edited promises, distinct from reviewed
out of all required, including removals. Show wider staleness checks separately in Spec and offer
manual review. Show why each promise is in, what was checked, by whom, at what depth, which checks
carried over, batch progress, what needs another check and missing notes. Show the writer's
verification and when it was made. Count accepted changes
individually and show proposals separately. Never present a partial inventory as a complete total,
a stalled check as a pass or a finished review as a landing. Session rows, composer and Spec use
the same answer. Name what holds the work and how to proceed.

## §app.spec-signoff/scope — Require only direct changes and check up to 10 others separately

Compare the session's and its linked workers' draft changes with their baselines. Require independent
review of every promise they directly added, edited or removed, once per id. Count net changes to
wording or authored records, including decisions and mappings, not reverted edits. At delivery
reconcile those changes with the actual selected result, including direct changes made in resolution.
Keep the reason for each inclusion. A partial list or a missing starting point isn't proof of no work.

A shared file, path ownership, dependency, structural parent, read, mention or search match never
adds a promise to the required set. Reviewers can consult related inputs without expanding that set.
If P requires Q and only Q's code changes, neither becomes required. Even if P is already under
review, that link alone never binds Q's code to P. A changed file reopens P's check only if P
maps it or the reviewer actually relied on it for P. Code-only work needs no verdict on unchanged
promises or separate reviewer verdict on each path.

**Possible staleness.** Automatically check up to 10 additional potentially stale promises per
session. Prefer relevant ones and rotate through outstanding work across sessions. Skip required
ids, avoid duplicate work in concurrent sessions and reuse current results within the trusted
project. Save the selection per session. Retrying, reopening or landing doesn't renew the allowance.
Existing spending limits apply; 10 counts promises, not calls or tokens. Keep manual review available.
These checks never delay Ready, count toward required progress or replace any required review.

**Drafts.** Scan every entry, including ignored, copied, untracked, orphaned and oddly named drafts.
Recognize housekeeping exactly; wait or recover on locks and transactions. Compare each immutable
base and proposal with current in either supported layout, including children, removals, field-only,
decision and mapping changes. Compose what would actually be promoted by promotion's conflict rules.
Count identical changes once with every source pinned. Competing versions, invalid graphs, malformed
inputs, ambiguous ownership and unapproved direct official edits block.

Distinguish pending work of this checkout, proved official changes, target-only drafts, retained
proposals, exclusions from this delivery and conflicts. Explain every leftover. A local landed flag
isn't proof. Carry the source inventory into a merge copy, not sibling drafts. A proposal left
behind needs no landing note, gives no credit and doesn't hold an accepted change beside it.

## §app.spec-signoff/rechecks — Reuse exact independent results and focus expired checks

Before spending on review, reconcile the whole new scope. Reuse authenticated per-promise results
across sessions, checkouts, restarts and confirmed landings of the same trusted project only. Require
matching policy, depth, evidence and reviewed inputs, valid provenance and no unresolved superseding
finding. Separate the reviewed content from the original comparison and delivery pins: promotion
alone costs no new review. Never transfer a Ready receipt or approval to a different
candidate. A commit, model choice or whole draft hash isn't a promise's identity.

Bind each comparison to the promise's own id, old and proposed words and authored fields (including
named tests, agreement, decisions, links and mappings), applicable boundaries and exclusions.
Bind only its own mapped implementation and any additional files the reviewer actually relied on
for this promise. Record those inputs per promise, including relevant differences, mode and absence.
Changing a link on the promise changes its record. Never follow the link to import another
promise's record, mappings or files into the check.

Normalize only known mechanical set-aside, promotion, evidence and generated check fields; verify
those separately. A changed input reopens that check even if only the target
moved. Unrelated changes don't. Rebuild the receipt against the snapshot, complete ordered keys,
notes and docs fit. Expiry alone doesn't make an unchanged promise required.

**Focused comparison** needs a trusted last signed-off snapshot and unchanged wording and record.
Supply prior evidence when available, the promise's full text, record, decisions and mappings, and
all changed hunks with context for its mapped and relied-on files since that snapshot. Require a
reason code and exact hunk references. Bind those files even when the finding doesn't cite them.
New, changed, removed, explicitly named, newly attributed, behaviour- or interface-relevant and
doubtful cases need full comparison, as does a missing prior snapshot. Escalate, never downgrade. Split work or block if it
won't fit. Never clip; require every fragment. A verifier can check the evidence, not comprehension.

## §app.spec-signoff/finish — Start independent review on finish or approval

Start on explicit Spec finish, a worktree done request, landing approval or an authorized continuation
that needs review. Spec offers start and retry even without a queue. Ending a reply, going idle,
opening a tab and polling status start no review, reconciliation job or finishing check. Finishing
isn't approval. Join repeated requests for the same generation. Keep the request, capture, review,
fix or decision needed, verified and ready states across interruptions.

**Writer and reviewer.** Keep writer and independent reviewer settings separate, including reviewer
backend, model, effort and optional fallback. Show actual actors and routes where known; disclose
same-model fallback. Never use the same actor. Run fresh isolated sessions with shipped instructions,
no writer or implementer conversation, shell, edits, project tools or workers. Give them only
restricted frozen reads and a result channel back to the waiting host. This needs neither the
queue's optional review nor a project command. If isolation or the reviewer is unavailable, pause
and explain how to retry. No author, operator, script, profile label, transcript or imported file
can supply a verdict. This separation assumes a trusted local host.

Review outstanding promises only, in small parallel groups sized to the actual text, diff and
context budgets within worker limits. Keep individual findings and retries. Authenticate the live
job and reviewer session; check shape, freshness and exact assignment. Reject missing, duplicate,
extra, late and cross-job answers. Only identical replay of an accepted result is harmless. Save
completed groups; partial coverage cannot pass. Stop cancels pending review for the session.
On Stop or reaching the spending limit, pause for explicit retry. Don't accept late results or
spend again on completed checks whose inputs still match. Only accepted verdicts count. Neither a legacy
comparison ticket, writer note, fit preview, agreement nor landing approval is a verdict.

**Verification notes.** The writer records intent, agreement where warranted and what was verified
before finishing. Require a current note per changed accepted record, not per draft. Unchanged,
already-current and proposal-only records need none. Bind the note to the words, record and
implementation checked. After an affected edit keep the old note as history and require the writer
to confirm again, even if the independent check now passes. Send routine corrections and missing
notes back to the writer, then recheck affected work independently.

## §app.spec-signoff/baseline — Keep review to direct changes even when history is missing

Pin the starting revision, target, unique merge base and initial dirty inventory. Compare merge
base to approved head, start to current head, head to index to working files and net base to working
files. Distinguish pre-existing edits and reverted intermediate changes from the session's work.
Recompute on target or lineage changes without dropping unreconciled obligations. On main compare
with the pinned start, never today's revision against itself. Without Git capture a sorted inventory
of content and modes and the old graph at start; compare with the next stable inventory. No project
definition or service setup is needed.

If there's no trustworthy earlier copy, including late activation, migration or lost lineage,
use the available session and worker baselines to check only their direct changes for Ready.
Never start a project-wide sweep or silently adopt today as the start. If the direct changes can't
be established, show coverage as unknown and hold Ready until they can be reconciled. An empty
initial graph is valid for a demonstrably new project, not a disappeared spec.

## §app.spec-signoff/shared-work — Review one folder together

Keep the obligation and its starting point in protected local state by project, canonical checkout
and branch and target, not by chat. Start at Spec-enabled session or worktree creation or attachment,
or on activation before further writes. Include delegated writers and mark work already in flight.
All actors in the same checkout contribute to one generation. Sibling checkouts have separate work.
Include Spec drafts even when ignored. A project that never used Spec and has no pending obligation
keeps its existing behaviour.

At startup or on reopening a chat, a default of Spec alone doesn't enroll an ordinary folder.
Look for a project, repository, existing Spec or tracked worktree. Turning on Spec for the chat
can start tracking a new project folder without Git, a project definition or an existing spec.

Keep the obligation with the branch and approval through restarts, turning Spec off, worker exit,
fork, detach, rebase and path changes. Recover ambiguous moves instead of starting over. Advance
the baseline only on confirmed completion or explicitly verified discard, never Ready alone.
On upgrade inventory open work, marks, drafts, approvals and in-flight runs. Preserve approvals
and notes; never invent independent checks or relabel confirmed historical landings. Hold unverifiable
work and require old clients to reload before an unguarded action.

## §app.spec-signoff/snapshot — Keep private working copies only during review

Never inventory or watch the home folder, its parents or private folders as projects, even on
explicit activation. Ask for a project folder instead. Within a project, skip private folders
such as `.pi`, `.claude`, `.codex` and `.local` without descending into them to set up watches.

Inventory the authorized project subtree directly, even with no declared boundary. Index flags or
an enclosing ignore rule must not hide work. Include tracked, staged, unstaged, untracked, deleted,
mode-only and both ends of renamed paths, claimed ignored files, drafts separately and other project
metadata. Pin committed objects and use unambiguous relative names without rename folding. Use only
trusted prior exclusions for private, generated and version-control internals. Check boundary and
exclusion edits under both rules. Hash relative path, type, mode and bytes or explicit absence.
Never follow links or read private files. In the working tree, index and committed trees, list
unmapped private files and symbolic links by name only and skip them. If that would hide a mapped
path or required spec metadata, block review instead of treating it as absent.
Keep the old owner and a deletion marker for a legitimate removal. Unsafe paths,
unsupported gitlinks, unmerged index, unreadable or unsafe binary comparisons, missing mappings,
incomplete lists and indivisible overflows block with the item and recovery action, never truncation.

Serialize capture per root. Freeze mutable inputs in a private immutable view addressed by content;
pin objects and graph versions. Repeat inventory, hashes, draft listing and refs. Retry instability,
then report busy. All review reads, including extra context, come from this view only. A temporary
edit restored during review can't supply different bytes for the original verdict. Reconcile live
content on submission, receipt issuance and each action. Publish only for the matching epoch and
generation. Changed inputs supersede the attempt. Watcher hints can invalidate a display, never
authorize a move. Local Ready describes the checked version, not the next instant.

Discard private review copies when review ends. Keep a versioned local journal and atomically
replaced validated index outside the project, independent of transcript and draft cleanup. Retain
hashes, manifests, policy, scope, input bindings, decisions, provenance, job and attempt,
assigned ids, depth, reviewer role and route, redacted findings, reasons and evidence references,
not review packets in the checkout. Identify each capture in the journal by hash, not another
copy of the file inventory. Validate on restart, revoke orphaned access, resume completed
work only by exact key and retry failures explicitly. Missing or corrupt state, uncertainty,
timeouts and unsafe copies hold Ready with a repair path. They don't prevent the chat from opening.

If the branch changed or a tracked folder moved, disappeared or was recreated, open the chat
and continue tracking its other folders. Hold Ready for work Sova can't identify. On upgrade,
reconcile older markers with the checkout before using them. Keep unresolved checks and their
starting point for recovery rather than silently starting over. A new checkout doesn't inherit an
old baseline or a hold just because it reuses a path, directory inode or branch name.

On confirmed landing or verified discard, retire only the session and delivery markers for the work
that ended. A missing folder alone doesn't prove discard. A landing doesn't settle another session's
work, later edits or excluded drafts, even when Git ignores them.

## §app.spec-signoff/choices — Ask once for outstanding decisions

Ask before rewriting already stale wording, when implementation falls short of agreement or when
visible behaviour is undecided. Never weaken a promise to fit. Reuse applicable unsuperseded Align
answers only for the exact change, checked by the reviewer. Keep session branch, document, decision,
target, premise, basis, source and safe statement apart from recommendation, attribution and reasons.
Require a resolvable user entry after the ask or verified user action. A sent message, model choice,
automatic, unknown or delegated decision, stale link, unsafe import, go-ahead or Land isn't the
user's answer. Preserve delegation as context. Align doesn't write Spec; its review is a hint unless
the same independent job proved those exact inputs and ids.

Keep one question per checkout epoch, promise or topic and premise revision, not per retry. Batch
open choices in Align or the owning chat when Align is off. Switching modes and worker handoff move
the same question. Chat, Align and queue point to one record. Accept one answer atomically and close
every view without duplicate reminders. Rewind, supersession or changed premises invalidate reuse;
ask once on conflicting answers rather than taking the newest. Spec alone and Delegate use the same
proof. Return matching fixes to the writer.

## §app.spec-signoff/delivery — Check the combined result before it leaves Sova

Keep approval separate from proof. A user can approve while fixes wait. Preserve the authorized
commit and draft pins; don't include later unrelated work. Keep standing approval for confirmed
in-scope fixes, checking fit-only claims and refreshing proof before repinning. Obtain explicit
inclusion approval for changes that need it, in the same decision where possible. A verdict never
widens approval.

Apply the same gate at Land, decisions, Land All and sets, typed and direct entry, before setting
drafts aside, on repin, fix, retry, resume, trial adoption and scheduling. Preserve ownership, user
authorization and atomic sets. Missing proof allows approved waiting only. A dry run grants nothing.
No exception for old approvals, no checks, Allow, Land Anyway or skipping optional review. Without
specs leaves drafts owed. Recompute for the changes actually included, giving no credit for
excluded drafts. A code-only delivery doesn't require review of unchanged official promises.
Skipping ordinary review never waives sign-off for included promise changes.

When removing an entry, switching off the queue or stopping it, try to cancel only the entry's
pending Spec review. Never stop a replacement session's review because it uses the same folder.
Even if the checkout moved or the review index is unreadable, a failure to cancel review must not
prevent Remove from Queue, leave the queue switched on or interrupt shutdown and timer cleanup.
None of these actions counts as landing or discarding the work.

After resolution, regeneration, docs, squash and the last mutation, freeze the actual tip. Compare
target to tip plus branch obligations and resolution changes against both parents. Reopen only
checks whose own bound inputs changed, including on the target. Before local intent or publication
and on retry check the exact tested tip and tree, target base, approval pins and proof.
Journal intent first. Move only
that immutable revision against the expected old target, even on checked-out targets. Rebuild on
target movement. For direct merges prepare the exact merge and docs in scratch first. For push or
request verify the actual pushed head after promotion and draft removal and its merge onto the pinned
target against the reviewed tree. Check again before push, request and recovery. Never blindly replay
an uncertain publish. At the intended target verify promotion and finish bookkeeping once; at the
old target recheck before retry; elsewhere reconcile.

Apply the check to Sova-managed direct promotion before writing, using pinned implementation on
main and snapshot evidence without Git. Raw Git, manual shell promotion and later remote merges
are outside enforcement and cannot issue proof. **Landed** needs confirmation per exact accepted
change: trusted promotion evidence, actual target revision or snapshot, reread official content,
applicable check bindings and deletion markers, including host and squash equivalents. Fetch and
verify the real landing. On mismatch report merged but unconfirmed. A preview, push, published
request, code-only merge, vanished draft or matching text alone never confirms a promise.
