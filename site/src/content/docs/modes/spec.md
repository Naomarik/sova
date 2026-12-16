---
title: Spec
description: With spec on, the agent works from the project's spec. It reads the claims a task touches before coding, and proposes changes to them in drafts that become official when its branch lands.
group: Modes
subgroup: Minor
order: 6
---

## The project's spec

A project's spec is its documentation of what the product does, kept in the repository under
`.sova/spec/`: Markdown files that state the claims, and a record of each claim in a small file
beside its Markdown file (an older spec may keep every record in one `manifest.json`; the tools read
both, and one command converts it). A
claim is one promise about the product, listed with the files that implement it and labels saying
how far it has been checked. A project with no spec yet can start one: the agent begins it in a
draft.

Spec is a minor mode: turn it on in the chat's mode menu (see [Modes](/docs/modes/)), in either
major mode. While it's on, the agent follows a guide in two parts. A short **finding-your-way**
part rides every turn. The **writing procedure** (drafts, agreement, evidence, promotion) reaches
the agent once, when it starts to change what the product does.

## Finding its way

The short part has the agent:

1. Search the spec with a few words of the task, a file or a name, and use the spec's map when
   that finds nothing.
2. Read the claims that fit, look at their neighbours, and check what relies on a claim it will
   change. A link it didn't read is unread, never absent.
3. Check each claim against the code it lists: a claim's labels are not proof, and where a claim
   and the code disagree, it says so.
4. Name the file or commit behind every finding, and report on the product, not on the spec
   procedure.

In Sova the agent does these look-ups with its `spec` tool, which every chat you code in and every
worker but a team's monitor has, whether or not spec is on. The tool only reads: the project's spec or
one of its drafts, in the chat's own folder or a worktree it tracks. In a project with no spec it
answers "This project has no spec here." For a folder that doesn't exist it answers with an error
saying so.

The spec tools a chat and its workers run, for look-ups and drafts alike, are the ones of the copy
of Sova that runs that chat, and the merge queue and releases use the running Sova's own, so a link
in your pi folder into an older copy of Sova never changes them. A pi terminal, and a chat on a
remote machine, use the tools installed in their own agent folder.

## Before coding

Before its first edit that changes what the product does, the agent reads the writing procedure.
If it hasn't read it by then, the procedure arrives once on its own, with the first spec note after
an edit or with your go-ahead on an alignment. After the chat is compacted it arrives again. It
never changes the chat's instructions, so a Claude Code chat doesn't restart for it.

The procedure has the agent read the claims the task touches, one passage at a time. It then
proposes the change to the spec in a **draft**, kept apart from the current spec, writing the new
promise before the code. A change reaches the spec only when it is **promoted**.

## While coding

After a tool call that brings new changed files, the agent gets a short **`[spec census]`** note on
that tool result. It says how many changed files the spec covers and how many no claim covers yet,
and names the new ones. Read-only tools don't trigger it.

If the change contradicts a claim that existed before the task, or changes what a user sees beyond
it, the agent updates that claim in the task's draft without asking: your go-ahead for the task
covers it. Its reply lists each one as "Also updates {claim}: {what}".

## With align on too

Without a project spec, decisions stay in the alignment and the session. With a spec, each
question can name the promise it decides. The agent records the answer only on that exact promise
in the draft. If the target is missing or ambiguous, it reports the decision as unlinked.
With align off, the agent can record a decision directly in a draft without making a card.

A promise's **decisions** keep the answer, its basis, who recorded it, when, and any recorded
decider and reason. What was recommended, why and by which model is kept beside it, even when you
chose something else. Accepting a recommendation never makes its reasoning yours, and a choice you
left to the agent is recorded as the agent's. Anything nobody recorded stays unknown.

Replacing an answer keeps the earlier one. `read` shows the choices that stand now, and
`read --history` adds the ones they replaced. `where` finds a promise by the words of its decisions and
named tests too, and says which one matched. Only new decisions carry these details: older ones stay
as they were recorded. Promoting a change to that
history or its test names alone leaves the existing check and test results in place. New checks
cover the behavior and words, not those lists. An older check of the whole record reads `unchecked`
if the lists it covered change.

A promise can name tests in its record's `tests` list. Those names and any saved with the check
appear together, once per exact test name. A name without a result reads *missing*, not *passing*.

An Align go-ahead starts work; it doesn't record your agreement to a promise. With Spec on, Align
hands the agent the recorded decisions but doesn't write the draft. Before building, the agent
records the decisions that change behavior in the draft. It marks a promise as agreed only if you
made a decision that still applies to that exact change, through your own reply after the question
or a verified choice. A delegated or model-made choice, a go-ahead, and Land don't count as your
answer. Neither an agreement nor a landing verification note counts as a review.

If the agent hasn't been given the writing procedure yet, it comes with the go-ahead. The build
updates those same promises, and they become official when the branch lands. If a later change
edits the numbers or names in a promise you agreed to without a new agreement, promotion points it out.

## Finishing

Before landing, the chat or its spec writer compares the affected promises with the implementation. It updates approved wording, asks before correcting a pre-existing discrepancy, and flags any shortfall against agreed behavior for your decision. **Session detail → Spec** shows the author's reason when given, and the review separately. **No wording change needed** means someone checked, not just that the words stayed the same. An edit to the promise or its implementation means it needs checking again. These writer checks are separate from independent review.

### Finish Spec work

The chat can finish its Spec work explicitly. Marking a branch done, approving a landing or starting review in **Session detail → Spec** also starts missing checks. Finishing a reply or opening the tab does not. Independent review uses the reviewer settings in your profile and can incur model charges. Only accepted promises this chat or its linked workers directly added, edited or removed count toward Ready. Sharing a folder, reading a promise or touching a file it lists doesn't add it. If a starting version is missing, Sova uses direct edit records. If it can't establish which changes belong to the chat, coverage is unknown. The writer can record intent for the exact draft changes and retry. Switching Spec off does not cancel pending checks.

In **Spec**, see which checks carried over from earlier work in the project and which need fresh review. A change to an implementation can invalidate the writer's verification note as well as the independent check. The old note stays in history. The writer gets routine corrections and missing notes. Sova reuses applicable answers from Align and brings unresolved choices together in Align or chat. Switching modes keeps the same questions. A go-ahead or a model's choice is not your answer. Retry after corrections.\n\nReady applies to the reviewed version only and is not permission to land. Sova checks all accepted changes included in the final combination, even if you skip optional queue review. Proposals stay separate.\n\nAdditional checks for possible drift are separate from Ready. Sova can automatically check up to 10 other promises per session, rotating through outstanding work. Retrying or landing doesn't reset that allowance. You can also request a manual check. One promise can require several model calls.

Once the agent stops editing, its next tool call carries one more line, the
**unread** line. It names the claims the agent's own changed files land in that the agent hasn't read
yet, ranked by the names, strings and numbers in the lines it changed, with a claim that only
shares a broad file with many others ranked lower: at most ten are marked read first, and the
rest are left to the one command that lists them, uncounted, so the line asks only for the ones it
names. A claim that still
states a value the change removed (say, "12 MB" after a limit went to 16 MB) says so and is always
marked read first. The agent reads the ones
marked first. The line comes once, and again only when a later edit lands in other claims.

When the work is done, the agent checks each promise it changed against what it built and records a
short note on what it checked. Its drafts become official when its branch lands: after the landing's
checks pass, the landing makes the branch's own drafts official in one step and commits that with
the code, so the docs land in the same merge as the code they describe, and there is no second,
docs-only merge. A branch may commit its drafts; only the official spec reaches the default branch,
never a draft folder, and drafts already on the default branch are left as they are. Drafts that wouldn't fit (a promise with no note, or one that changed on the default
branch since) hold the branch and go back to its chat, which fixes them without a new commit. The
merge queue makes them official in its merge copy before its checks run, so the docs that land were
tested; pressing Land never records you as agreeing to them. Where nothing lands branches, the agent runs that one step
itself before its last commit; drafts made on the default branch in the project's main folder stay
uncommitted there (Git ignores them in that folder only). A draft whose branch already landed without it lands with that
branch's next Land.

A turn with spec on ends when the model stops, as one with spec off does. Nothing re-prompts it,
and the "Also updates" line is the only spec line a reply carries; nothing checks it.

The tools check structure: that a claim exists, maps to files and is labelled. No check proves a
claim is true. That is still a reading of the code. Two readings a claim's line shows beside its labels
say how far that reading went: `checked <date> by <who>` when a landing kept a check of the record and
the words a reader sees now (else `unchecked`), and `out of date` or `unknown` when a promise's own words
no longer come first in Git — its code moved since, or nothing dates it. Neither is a state of the spec
or a reason to refuse anything.

## The spec writer

A chat's [profile](/docs/subagent-profiles/) can name a **spec writer**: a helper that
writes the spec drafts while spec is on, so the main model doesn't have to. Set it in the profile's
**Spec writer** row ("Use a spec writer while spec is on"). The gear on spec's row in the mode
menu opens that row for the profile this chat's helpers run on. With none, the session writes
the spec itself. Without a fallback, if the writer can't run, the session writes it too.

## What workers get

Spec is the one minor mode that reaches workers. While it's on, every worker the chat starts gets
the same short part and a short note. A worker that writes code also gets the writing procedure
once, with its first spec note, its own duties first. A worker whose instructions don't carry the
guide gets a brief quoting the rules from both parts. The note says:

- its brief is its go-ahead;
- it works in the draft its brief names, or says which one it started;
- it doesn't commit unless its brief says so, and then only on its brief's branch, never by
  landing on the default branch; its notes on what it verified go in its draft, which lands with
  the branch;
- its final report lists each claim it updated that existed before the task.

When a worker that wrote code finishes, its summary carries one line naming the claims its changes
landed in, and the changed files no claim covers.

A worker gets the modes its parent has when it starts, so turning spec on or off later doesn't reach
a worker that's already running. A team's monitor gets no guide. A worker that runs on its worktree's
own agent folder has spec only while its parent has it on, too.

## Project coding sessions

A project has no coding-mode setting of its own: its coding sessions start in this computer's
default mode, the one the default profile starts in (**Update {name}** in a chat's mode menu saves it), and the project page names
it. A coding session has spec only when that default does, and you or an Overseer can turn it on or off
in a running session, as in any chat.
